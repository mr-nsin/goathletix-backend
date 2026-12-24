import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { SupabaseService } from '../../supabase.service';
import {
  assertEvent,
  failWith,
  isMissing,
  notSetUp,
  pageAll,
} from '../growth/growth.shared';
import { writeAudit } from '../verification/audit-log';
import type { FormKind, FormReplyDto, SaveFormDto } from './public-forms.dto';

interface FormRow {
  id: string;
  organizer_id: string;
  event_id: string | null;
  kind: FormKind;
  slug: string;
  is_enabled: boolean;
  intro: string | null;
}

export interface ReplyRow {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  company: string | null;
  rating: number | null;
  message: string | null;
  created_at: string;
}

const COLUMNS = 'id, organizer_id, event_id, kind, slug, is_enabled, intro';
const REPLY_COLUMNS =
  'id, name, email, phone, company, rating, message, created_at';
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** A readable slug with a random tail, so form addresses cannot be guessed from the organiser name alone. */
export function makeSlug(label: string, kind: string): string {
  const base = label
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/, '');
  return [base, kind, randomBytes(3).toString('hex')].filter(Boolean).join('-');
}

/** The fields a reply must carry, by kind. Returns the first problem in plain words. */
export function replyProblem(kind: FormKind, dto: FormReplyDto): string | null {
  if (kind === 'feedback') {
    if (dto.rating === undefined && !dto.message)
      return 'Give a rating or write a comment';
    return null;
  }
  if (!dto.name) return 'Enter your name';
  if (!dto.email) return 'Enter your email';
  if (kind === 'sponsor' && !dto.company) return 'Enter your company name';
  if (kind === 'sponsor' && !dto.message) return 'Write a short message';
  if (dto.consent !== true)
    return 'Please agree to be contacted by the organiser';
  return null;
}

@Injectable()
export class PublicFormsService {
  private readonly logger = new Logger(PublicFormsService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async list(organizerId: string) {
    const { data, error } = await this.supabase.client
      .from('organiser_public_forms')
      .select(COLUMNS)
      .eq('organizer_id', organizerId)
      .order('created_at', { ascending: true });
    if (isMissing(error)) return { setup_needed: true, data: [] };
    if (error) failWith(this.logger, 'load your forms', error);
    const forms = (data ?? []) as FormRow[];
    const counts = await Promise.all(
      forms.map(async (f) => {
        const r = await this.supabase.client
          .from('organiser_form_replies')
          .select('id', { count: 'exact', head: true })
          .eq('form_id', f.id);
        return r.count ?? 0;
      }),
    );
    return {
      setup_needed: false,
      data: forms.map((f, i) => ({ ...this.view(f), replies: counts[i] })),
    };
  }

  /** Switches a form on or off, creating it (with its address) the first time. */
  async save(organizerId: string, userId: string, dto: SaveFormDto) {
    const eventId = dto.eventId ?? null;
    let label = '';
    if (eventId) {
      const event = await assertEvent(
        this.supabase,
        this.logger,
        organizerId,
        eventId,
      );
      label = event.event_name ?? '';
    }
    let existing = this.supabase.client
      .from('organiser_public_forms')
      .select(COLUMNS)
      .eq('organizer_id', organizerId)
      .eq('kind', dto.kind);
    existing = eventId
      ? existing.eq('event_id', eventId)
      : existing.is('event_id', null);
    const found = await existing.maybeSingle<FormRow>();
    if (isMissing(found.error)) throw notSetUp();
    if (found.error) failWith(this.logger, 'load the form', found.error);

    const change = {
      is_enabled: dto.isEnabled,
      ...(dto.intro !== undefined ? { intro: dto.intro || null } : {}),
    };
    let saved: { data: FormRow | null; error: { message: string } | null };
    if (found.data) {
      saved = await this.supabase.client
        .from('organiser_public_forms')
        .update(change)
        .eq('id', found.data.id)
        .eq('organizer_id', organizerId)
        .select(COLUMNS)
        .single<FormRow>();
    } else {
      if (!label) label = (await this.organiserName(organizerId)) ?? '';
      saved = await this.supabase.client
        .from('organiser_public_forms')
        .insert({
          organizer_id: organizerId,
          event_id: eventId,
          kind: dto.kind,
          slug: makeSlug(label, dto.kind),
          ...change,
        })
        .select(COLUMNS)
        .single<FormRow>();
    }
    if (saved.error || !saved.data)
      failWith(
        this.logger,
        'save the form',
        saved.error ?? { message: 'no row' },
      );
    await writeAudit(this.supabase, {
      organizerId,
      eventId,
      actorUserId: userId,
      action: 'publicform.update',
      entityType: 'public_form',
      entityId: saved.data.id,
      summary: `${dto.isEnabled ? 'Switched on' : 'Switched off'} the ${dto.kind} form`,
      changes: { kind: dto.kind, isEnabled: dto.isEnabled },
    });
    return this.view(saved.data);
  }

  async replies(organizerId: string, formId: string) {
    await this.assertForm(organizerId, formId);
    const { rows, truncated } = await pageAll<ReplyRow>(
      this.logger,
      'load replies',
      (from, to) =>
        this.supabase.client
          .from('organiser_form_replies')
          .select(REPLY_COLUMNS)
          .eq('form_id', formId)
          .eq('organizer_id', organizerId)
          .order('created_at', { ascending: false })
          .order('id', { ascending: true })
          .range(from, to),
    );
    return { data: rows, truncated };
  }

  async exportReplies(organizerId: string, userId: string, formId: string) {
    const out = await this.replies(organizerId, formId);
    await writeAudit(this.supabase, {
      organizerId,
      eventId: null,
      actorUserId: userId,
      action: 'publicform.export',
      entityType: 'public_form',
      entityId: formId,
      summary: `Exported ${out.data.length} form replies`,
      changes: { rows: out.data.length },
    });
    return out;
  }

  /* ---- public ------------------------------------------------------- */

  async publicForm(slug: string) {
    const form = await this.openForm(slug);
    const organiser = await this.organiserName(form.organizer_id);
    let eventName: string | null = null;
    if (form.event_id) {
      const { data } = await this.supabase.client
        .from('events')
        .select('event_name')
        .eq('id', form.event_id)
        .eq('publication_status', 'published')
        .maybeSingle<{ event_name: string | null }>();
      eventName = data?.event_name ?? null;
    }
    return {
      kind: form.kind,
      intro: form.intro,
      organiser: organiser ?? '',
      eventName,
    };
  }

  /** Stores the reply and answers only that it was received: nothing typed is sent back. */
  async reply(slug: string, dto: FormReplyDto) {
    const form = await this.openForm(slug);
    const problem = replyProblem(form.kind, dto);
    if (problem) throw new BadRequestException(problem);
    const feedback = form.kind === 'feedback';
    const { error } = await this.supabase.client
      .from('organiser_form_replies')
      .insert({
        form_id: form.id,
        organizer_id: form.organizer_id,
        name: dto.name || null,
        email: dto.email || null,
        phone: feedback ? null : dto.phone || null,
        company: form.kind === 'sponsor' ? dto.company || null : null,
        rating: feedback ? (dto.rating ?? null) : null,
        message: dto.message || null,
      });
    if (error) failWith(this.logger, 'send your reply', error);
    return { received: true };
  }

  /* ------------------------------------------------------------------ */

  private view(f: FormRow) {
    return {
      id: f.id,
      kind: f.kind,
      eventId: f.event_id,
      slug: f.slug,
      isEnabled: f.is_enabled,
      intro: f.intro,
      path: `/f/${f.slug}`,
    };
  }

  private async openForm(slug: string): Promise<FormRow> {
    const closed = () => new NotFoundException('This form is not open');
    if (slug.length > 80 || !SLUG_RE.test(slug)) throw closed();
    const { data, error } = await this.supabase.client
      .from('organiser_public_forms')
      .select(COLUMNS)
      .eq('slug', slug)
      .eq('is_enabled', true)
      .maybeSingle<FormRow>();
    if (isMissing(error)) throw closed();
    if (error) failWith(this.logger, 'load the form', error);
    if (!data) throw closed();
    return data;
  }

  private async assertForm(organizerId: string, formId: string) {
    const { data, error } = await this.supabase.client
      .from('organiser_public_forms')
      .select('id')
      .eq('id', formId)
      .eq('organizer_id', organizerId)
      .maybeSingle<{ id: string }>();
    if (isMissing(error)) throw notSetUp();
    if (error) failWith(this.logger, 'load the form', error);
    if (!data) throw new NotFoundException('Form not found');
  }

  private async organiserName(organizerId: string): Promise<string | null> {
    const { data } = await this.supabase.client
      .from('organizers')
      .select('name')
      .eq('id', organizerId)
      .maybeSingle<{ name: string | null }>();
    return data?.name ?? null;
  }
}
