import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  Optional,
  NotFoundException,
} from '@nestjs/common';
import { NotifyService } from '../../common/mail/notify.service';
import { verificationOn } from '../competitions/verification';
import { SupabaseService } from '../../supabase.service';
import { cast, writeAudit } from '../waivers/audit-log';
import {
  CreateCertificateTemplateDto,
  IssueCertificatesDto,
  UpdateCertificateTemplateDto,
} from './dto/certificate.dto';

// `*` so the optional `design` column is returned once its SQL is applied, and nothing breaks before that.
const TEMPLATE_COLUMNS = '*, certificate_template_events(event_id)';

/** PostgREST or Postgres saying a column is not there yet (pending SQL). */
const missingColumn = (error: DbError | null) =>
  error?.code === 'PGRST204' || error?.code === '42703';
const MAX_ISSUE = 5000;
const CHUNK = 200;
/** 9 random bytes, hex: the DB default for verification_code. */
const CODE_PATTERN = /^[0-9a-f]{18}$/;

interface DbError {
  code?: string;
  message: string;
}

export interface TemplateRow {
  id: string;
  kind: string;
  is_active: boolean;
  applies_to_all_events: boolean;
  [column: string]: unknown;
}

interface TicketRow {
  id: string;
  participant_id: string;
  status: string;
}

@Injectable()
export class CertificatesService {
  private readonly logger = new Logger(CertificatesService.name);

  constructor(
    private readonly supabase: SupabaseService,
    @Optional() private readonly notify?: NotifyService,
  ) {}

  async list(organizerId: string): Promise<TemplateRow[]> {
    const { data, error } = await this.supabase.client
      .from('certificate_templates')
      .select(TEMPLATE_COLUMNS)
      .eq('organizer_id', organizerId)
      .order('created_at', { ascending: false });
    if (error) this.fail('list', error);
    return data ?? [];
  }

  async create(
    organizerId: string,
    userId: string,
    dto: CreateCertificateTemplateDto,
  ) {
    const allEvents = dto.allEvents ?? false;
    const eventIds = dto.eventIds ?? [];
    if (!allEvents && eventIds.length > 0) {
      await this.assertEvents(organizerId, eventIds);
    }
    const insert = (row: Record<string, unknown>) =>
      this.supabase.client
        .from('certificate_templates')
        .insert(row)
        .select('id')
        .single();
    const row = {
      organizer_id: organizerId,
      name: dto.name,
      kind: dto.kind,
      title: dto.title,
      body: dto.body,
      signatory_name: dto.signatoryName,
      signatory_role: dto.signatoryRole ?? null,
      ...(dto.accent ? { accent: dto.accent } : {}),
      ...(dto.orientation ? { orientation: dto.orientation } : {}),
      logo_path: dto.logoPath ?? null,
      show_team: dto.showTeam ?? false,
      show_position: dto.showPosition ?? false,
      show_result: dto.showResult ?? false,
      ...(dto.resultLabel ? { result_label: dto.resultLabel } : {}),
      applies_to_all_events: allEvents,
      created_by: userId,
    };
    let { data, error } = await insert({
      ...row,
      ...(dto.design ? { design: dto.design } : {}),
    });
    if (dto.design && missingColumn(error))
      ({ data, error } = await insert(row));
    if (error) this.fail('create', error);
    const { id } = cast<{ id: string }>(data);
    if (!allEvents && eventIds.length > 0) {
      const linked = await this.supabase.client
        .from('certificate_template_events')
        .insert(eventIds.map((event_id) => ({ template_id: id, event_id })));
      if (linked.error) this.fail('create events', linked.error);
    }
    await writeAudit(this.supabase, this.logger, {
      organizerId,
      actorUserId: userId,
      action: 'certificate_template.create',
      entityType: 'certificate_template',
      entityId: id,
      summary: 'Certificate template created',
      changes: { kind: dto.kind, events: eventIds.length },
    });
    return this.get(organizerId, id);
  }

  async update(
    organizerId: string,
    userId: string,
    templateId: string,
    dto: UpdateCertificateTemplateDto,
  ) {
    await this.get(organizerId, templateId);
    const changed = Object.keys(dto);
    if (changed.length === 0) {
      throw new BadRequestException('Nothing to change');
    }
    if (dto.eventIds) await this.assertEvents(organizerId, dto.eventIds);

    const map: Record<string, unknown> = {
      name: dto.name,
      kind: dto.kind,
      title: dto.title,
      body: dto.body,
      signatory_name: dto.signatoryName,
      signatory_role: dto.signatoryRole,
      accent: dto.accent,
      orientation: dto.orientation,
      logo_path: dto.logoPath,
      show_team: dto.showTeam,
      show_position: dto.showPosition,
      show_result: dto.showResult,
      result_label: dto.resultLabel,
      applies_to_all_events: dto.allEvents,
      is_active: dto.isActive,
      design: dto.design,
    };
    const patch = Object.fromEntries(
      Object.entries(map).filter(([, value]) => value !== undefined),
    );
    if (Object.keys(patch).length > 0) {
      const save = (row: Record<string, unknown>) =>
        this.supabase.client
          .from('certificate_templates')
          .update(row)
          .eq('id', templateId)
          .eq('organizer_id', organizerId);
      let { error } = await save(patch);
      if (patch.design && missingColumn(error)) {
        const { design: _design, ...rest } = patch;
        error = Object.keys(rest).length ? (await save(rest)).error : null;
      }
      if (error) this.fail('update', error);
    }
    if (dto.eventIds) await this.syncEvents(templateId, dto.eventIds);
    await writeAudit(this.supabase, this.logger, {
      organizerId,
      actorUserId: userId,
      action: 'certificate_template.update',
      entityType: 'certificate_template',
      entityId: templateId,
      summary: 'Certificate template updated',
      changes: { fields: changed },
    });
    return this.get(organizerId, templateId);
  }

  /** Only a design that never issued anything can be deleted: issued certificates keep pointing at theirs. */
  async remove(organizerId: string, userId: string, templateId: string) {
    await this.get(organizerId, templateId);
    const { error } = await this.supabase.client
      .from('certificate_templates')
      .delete()
      .eq('id', templateId)
      .eq('organizer_id', organizerId);
    if (error?.code === '23503') {
      throw new ConflictException(
        'Certificates were already issued from this design, so it cannot be deleted',
      );
    }
    if (error) this.fail('delete', error);
    await writeAudit(this.supabase, this.logger, {
      organizerId,
      actorUserId: userId,
      action: 'certificate_template.delete',
      entityType: 'certificate_template',
      entityId: templateId,
      summary: 'Certificate template deleted',
    });
    return { deleted: true };
  }

  async issue(
    organizerId: string,
    userId: string,
    eventId: string,
    dto: IssueCertificatesDto,
  ) {
    const wantsList = dto.ticketIds !== undefined;
    if (wantsList === (dto.allFinishers === true)) {
      throw new BadRequestException(
        'Give either ticketIds or allFinishers, not both',
      );
    }
    await this.requireEvent(organizerId, eventId);
    const template = await this.get(organizerId, dto.templateId);
    if (!template.is_active) {
      throw new ConflictException('This template is switched off');
    }
    if (!(await this.covers(template, eventId))) {
      throw new BadRequestException('This template does not cover the event');
    }

    const tickets = wantsList
      ? await this.ticketsByIds(eventId, dto.ticketIds ?? [])
      : await this.finishers(eventId);
    if ((dto.position || dto.resultText) && tickets.length !== 1) {
      throw new BadRequestException(
        'Position and result can only be set for a single ticket',
      );
    }
    const allowed =
      template.kind === 'participation'
        ? ['confirmed', 'checked_in']
        : ['checked_in'];
    if (tickets.some((t) => !allowed.includes(t.status))) {
      throw new BadRequestException(
        `A ${template.kind} certificate needs ${allowed.join(' or ')} tickets`,
      );
    }

    // With winner verification on, anything that states a placing needs a verified result behind it.
    if (template.kind !== 'participation' || dto.position || dto.resultText) {
      await this.requireVerified(eventId, tickets);
    }

    const existing = await this.issuedTickets(template.id, eventId);
    const fresh = tickets.filter((t) => !existing.has(t.id));
    const issued: {
      id: string;
      ticket_id: string;
      verification_code: string;
    }[] = [];
    for (let i = 0; i < fresh.length; i += CHUNK) {
      const { data, error } = await this.supabase.client
        .from('certificate_issues')
        .insert(
          fresh.slice(i, i + CHUNK).map((t) => ({
            template_id: template.id,
            event_id: eventId,
            ticket_id: t.id,
            participant_id: t.participant_id,
            position: dto.position ?? null,
            result_text: dto.resultText ?? null,
            issued_by: userId,
          })),
        )
        .select('id, ticket_id, verification_code');
      if (error?.code === '23505') {
        throw new ConflictException('Some certificates were already issued');
      }
      if (error) this.fail('issue', error);
      issued.push(...((data ?? []) as unknown as typeof issued));
    }
    void this.notify?.certificates(organizerId, eventId, issued);
    await writeAudit(this.supabase, this.logger, {
      organizerId,
      eventId,
      actorUserId: userId,
      action: 'certificate.issue',
      entityType: 'certificate_template',
      entityId: template.id,
      summary: `Issued ${issued.length} certificates`,
      changes: {
        issued: issued.length,
        already_issued: tickets.length - fresh.length,
      },
    });
    return {
      issued: issued.length,
      already_issued: tickets.length - fresh.length,
      certificates: issued,
    };
  }

  /** Public check page: who, which event, when. Nothing else leaves the database. */
  async verify(code: string) {
    if (!CODE_PATTERN.test(code)) throw new NotFoundException('Not found');
    const { data, error } = await this.supabase.client
      .from('certificate_issues')
      .select('issued_at, status, participants(full_name), events(event_name)')
      .eq('verification_code', code)
      .maybeSingle();
    if (error) this.fail('verify', error);
    const row = data as unknown as {
      issued_at: string;
      status: string;
      participants: { full_name: string } | null;
      events: { event_name: string } | null;
    } | null;
    if (!row || row.status !== 'issued') {
      throw new NotFoundException('Not found');
    }
    return {
      valid: true,
      name: row.participants?.full_name ?? null,
      event: row.events?.event_name ?? null,
      issued_at: row.issued_at,
    };
  }

  private async get(
    organizerId: string,
    templateId: string,
  ): Promise<TemplateRow> {
    const { data, error } = await this.supabase.client
      .from('certificate_templates')
      .select(TEMPLATE_COLUMNS)
      .eq('id', templateId)
      .eq('organizer_id', organizerId)
      .maybeSingle();
    if (error) this.fail('get', error);
    if (!data) throw new NotFoundException('Template not found');
    return cast<TemplateRow>(data);
  }

  private async requireEvent(organizerId: string, eventId: string) {
    const { data, error } = await this.supabase.client
      .from('events')
      .select('id')
      .eq('id', eventId)
      .eq('organizer_id', organizerId)
      .maybeSingle();
    if (error) this.fail('event', error);
    if (!data) throw new NotFoundException('Event not found');
  }

  private async covers(template: TemplateRow, eventId: string) {
    if (template.applies_to_all_events) return true;
    const { data, error } = await this.supabase.client
      .from('certificate_template_events')
      .select('event_id')
      .eq('template_id', template.id)
      .eq('event_id', eventId);
    if (error) this.fail('covers', error);
    return (data ?? []).length > 0;
  }

  private async ticketsByIds(
    eventId: string,
    ids: string[],
  ): Promise<TicketRow[]> {
    const { data, error } = await this.supabase.client
      .from('tickets')
      .select('id, participant_id, status')
      .eq('event_id', eventId)
      .in('id', ids);
    if (error) this.fail('tickets', error);
    const rows = (data ?? []) as unknown as TicketRow[];
    if (rows.length !== new Set(ids).size) {
      throw new NotFoundException('Ticket not found');
    }
    return rows;
  }

  private async finishers(eventId: string): Promise<TicketRow[]> {
    const { data, error } = await this.supabase.client
      .from('tickets')
      .select('id, participant_id, status')
      .eq('event_id', eventId)
      .eq('status', 'checked_in')
      .range(0, MAX_ISSUE - 1);
    if (error) this.fail('finishers', error);
    return data ?? [];
  }

  private async requireVerified(eventId: string, tickets: { id: string }[]) {
    let on: boolean;
    try {
      on = await verificationOn(this.supabase.client, eventId);
    } catch (err) {
      this.logger.error(String(err));
      throw new InternalServerErrorException('Could not complete the request');
    }
    if (!on) return;
    const verified = new Set<string>();
    for (let i = 0; i < tickets.length; i += CHUNK) {
      const { data, error } = await this.supabase.client
        .from('events_results')
        .select('ticket_id')
        .eq('event_id', eventId)
        .in(
          'ticket_id',
          tickets.slice(i, i + CHUNK).map((t) => t.id),
        )
        .not('verified_at', 'is', null);
      if (error) this.fail('verified results', error);
      for (const r of (data ?? []) as unknown as { ticket_id: string }[])
        verified.add(r.ticket_id);
    }
    const open = tickets.filter((t) => !verified.has(t.id)).length;
    if (open)
      throw new ConflictException(
        `Winner verification is on. Verify the results first: ${open} of these entries have no verified result`,
      );
  }

  private async issuedTickets(templateId: string, eventId: string) {
    const { data, error } = await this.supabase.client
      .from('certificate_issues')
      .select('ticket_id')
      .eq('template_id', templateId)
      .eq('event_id', eventId)
      .range(0, MAX_ISSUE - 1);
    if (error) this.fail('issued', error);
    return new Set(
      ((data ?? []) as unknown as { ticket_id: string }[]).map(
        (r) => r.ticket_id,
      ),
    );
  }

  private async assertEvents(organizerId: string, eventIds: string[]) {
    if (eventIds.length === 0) return;
    const { data, error } = await this.supabase.client
      .from('events')
      .select('id')
      .eq('organizer_id', organizerId)
      .in('id', eventIds);
    if (error) this.fail('events', error);
    if ((data ?? []).length !== new Set(eventIds).size) {
      throw new NotFoundException('Event not found');
    }
  }

  private async syncEvents(templateId: string, wanted: string[]) {
    const { data, error } = await this.supabase.client
      .from('certificate_template_events')
      .select('event_id')
      .eq('template_id', templateId);
    if (error) this.fail('template events', error);
    const current = ((data ?? []) as unknown as { event_id: string }[]).map(
      (r) => r.event_id,
    );
    const add = wanted.filter((id) => !current.includes(id));
    const drop = current.filter((id) => !wanted.includes(id));
    if (add.length > 0) {
      const res = await this.supabase.client
        .from('certificate_template_events')
        .insert(add.map((event_id) => ({ template_id: templateId, event_id })));
      if (res.error) this.fail('link events', res.error);
    }
    if (drop.length > 0) {
      const res = await this.supabase.client
        .from('certificate_template_events')
        .delete()
        .eq('template_id', templateId)
        .in('event_id', drop);
      if (res.error) this.fail('unlink events', res.error);
    }
  }

  private fail(action: string, error: DbError): never {
    if (error.code && ['23514', '22P02', '23502'].includes(error.code)) {
      throw new BadRequestException('The certificate details are not valid');
    }
    this.logger.error(`${action} -> ${error.code ?? ''}: ${error.message}`);
    throw new InternalServerErrorException('Could not complete the request');
  }
}
