import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  createHash,
  randomBytes,
  randomInt,
  scryptSync,
  timingSafeEqual,
} from 'crypto';
import { MailService } from '../common/mail/mail.service';
import { siteUrl } from '../common/mail/templates';
import { transferredTickets } from '../common/transferred-tickets';
import { dayOf, istToday } from '../organiser/event-lifecycle.logic';
import { isMissingColumn } from '../organiser/growth/growth.shared';
import { writeAudit } from '../organiser/verification/audit-log';
import { changesEnded } from '../registrations/changes-window';
import { SupabaseService } from '../supabase.service';
import type { HubUpdateDto } from './participant-hub.dto';

export const CODE_TTL_MS = 10 * 60_000;
export const SESSION_TTL_MS = 30 * 60_000;
export const MAX_ATTEMPTS = 5;
export const MAX_CODES_PER_HOUR = 5;
export const RESEND_AFTER_MS = 60_000;

const WRONG = 'That code is wrong or has expired. Ask for a new one.';
const WAITING =
  'A name correction for this entry is already waiting for the organiser';
const OFF = 'Signing in by email code is not switched on yet';

export const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');
const hashCode = (code: string, salt: string) =>
  scryptSync(code, salt, 32).toString('hex');
/**
 * An ilike pattern for a whole address, ignoring case. PostgREST reads `*` as a wildcard and it cannot be escaped,
 * so it becomes "any one character" and every match is then compared in code (`sameAddress`).
 */
const exact = (value: string) =>
  value.replace(/[\\%_]/g, '\\$&').replace(/\*/g, '_');
const sameAddress = (stored: unknown, email: string) =>
  typeof stored === 'string' &&
  stored.trim().toLowerCase() === email.toLowerCase();

interface CodeRow {
  id: string;
  salt: string;
  code_hash: string;
  attempts: number;
  expires_at: string;
}

interface EntryRow {
  id: string;
  ticket_number: string | null;
  status: string;
  attendee_name: string | null;
  bib_number: string | null;
  qr_token: string;
  event: {
    id: string;
    event_name: string | null;
    start_date?: string | null;
    event_date?: string | null;
    end_date?: string | null;
    organizer_id?: string;
    changes_allowed_until?: string | null;
    city?: string | null;
    status?: string | null;
  } | null;
  category: { label: string } | null;
  event_id?: string;
  participant_id?: string | null;
  participants?: {
    full_name: string | null;
    email: string | null;
    phone: string | null;
  } | null;
  order?: { buyer_email: string | null } | null;
}

const ENTRY_COLUMNS =
  'id, ticket_number, status, attendee_name, bib_number, qr_token, event_id, participant_id, participants(full_name, email, phone), order:orders(buyer_email), event:events(*), category:event_categories(label)';
const EDITABLE_STATUS = ['reserved', 'confirmed', 'checked_in'];

/** What the person who booked may still change on an entry. */
interface EditRules {
  name: boolean;
  contact: boolean;
  /** Why nothing can be changed, when nothing can. */
  reason: string | null;
}

const fixed = (reason: string): EditRules => ({
  name: false,
  contact: false,
  reason,
});

/**
 * A participant without an account proves an email address with a one-time code and then sees every entry made with
 * that address. The answer to "send me a code" never depends on whether the address is known: the lookup and the
 * mail run after the response. Codes and session tokens are stored hashed; addresses are never logged.
 */
@Injectable()
export class ParticipantSelfService {
  private readonly logger = new Logger(ParticipantSelfService.name);

  /** The work that runs after the response, kept so tests can wait for it. */
  pending: Promise<void> = Promise.resolve();
  /** Replaced in tests. */
  now = () => Date.now();

  constructor(
    private readonly supabase: SupabaseService,
    private readonly mail: MailService,
  ) {}

  async requestCode(email: string) {
    if (!this.mail.configured()) throw new ServiceUnavailableException(OFF);
    const ready = await this.supabase.client
      .from('participant_codes')
      .select('id')
      .limit(1);
    if (ready.error) throw new ServiceUnavailableException(OFF);
    this.pending = this.issue(email).catch((e: unknown) => {
      this.logger.error(
        `code not issued: ${e instanceof Error ? e.message : 'error'}`,
      );
    });
    return { sent: true };
  }

  async verify(email: string, code: string) {
    const { data, error } = await this.supabase.client
      .from('participant_codes')
      .select('id, salt, code_hash, attempts, expires_at')
      .eq('email_hash', sha256(email))
      .is('consumed_at', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle<CodeRow>();
    if (error) this.fail('code lookup', error);
    if (
      !data ||
      data.attempts >= MAX_ATTEMPTS ||
      new Date(data.expires_at).getTime() <= this.now()
    )
      throw new BadRequestException(WRONG);
    // Count the try before comparing, only if nobody else counted it meanwhile.
    const counted = await this.supabase.client
      .from('participant_codes')
      .update({ attempts: data.attempts + 1 })
      .eq('id', data.id)
      .eq('attempts', data.attempts)
      .select('id');
    if (counted.error) this.fail('code attempt', counted.error);
    if (!counted.data?.length) throw new BadRequestException(WRONG);
    const given = Buffer.from(hashCode(code, data.salt));
    const stored = Buffer.from(data.code_hash);
    if (given.length !== stored.length || !timingSafeEqual(given, stored))
      throw new BadRequestException(WRONG);
    const used = await this.supabase.client
      .from('participant_codes')
      .update({ consumed_at: new Date(this.now()).toISOString() })
      .eq('id', data.id)
      .is('consumed_at', null)
      .select('id');
    if (used.error) this.fail('code use', used.error);
    if (!used.data?.length) throw new BadRequestException(WRONG);

    const token = randomBytes(32).toString('hex');
    const session = await this.supabase.client
      .from('participant_sessions')
      .insert({
        token_hash: sha256(token),
        email,
        expires_at: new Date(this.now() + SESSION_TTL_MS).toISOString(),
      });
    if (session.error) this.fail('session', session.error);
    return { token, expiresInSeconds: SESSION_TTL_MS / 1000 };
  }

  async entries(authorization: string | undefined) {
    const email = await this.sessionEmail(authorization);
    const [mine, bought] = await Promise.all([
      this.supabase.client
        .from('participants')
        .select('id, email')
        .ilike('email', exact(email))
        .limit(200),
      this.supabase.client
        .from('orders')
        .select('id, buyer_email')
        .ilike('buyer_email', exact(email))
        .limit(200),
    ]);
    if (mine.error) this.fail('participants', mine.error);
    if (bought.error) this.fail('orders', bought.error);
    const rows = new Map<string, EntryRow>();
    await this.tickets('participant_id', ids(mine.data, 'email', email), rows);
    await this.tickets(
      'order_id',
      ids(bought.data, 'buyer_email', email),
      rows,
    );

    const certificates = new Map<string, string[]>();
    if (rows.size) {
      const { data, error } = await this.supabase.client
        .from('certificate_issues')
        .select('ticket_id, verification_code')
        .in('ticket_id', [...rows.keys()])
        .eq('status', 'issued');
      if (error) this.logger.warn(`certificates -> ${error.code ?? 'error'}`);
      for (const c of (data ?? []) as {
        ticket_id: string;
        verification_code: string;
      }[])
        certificates.set(c.ticket_id, [
          ...(certificates.get(c.ticket_id) ?? []),
          c.verification_code,
        ]);
    }

    // Only the address that made the booking may change it, and only then are contact details shown.
    // A transferred entry belongs to someone else now: no contact details, no edits.
    const booked = [...rows.values()].filter((t) => bookedBy(t, email));
    const moved = await transferredTickets(
      this.supabase,
      this.logger,
      booked.map((t) => t.id),
    );
    // The buyer of a transferred entry keeps the record, not the pass: no ticket link, QR or certificate.
    const handedOn = new Set(
      booked
        .filter(
          (t) =>
            moved.has(t.id) && t.participants?.email?.toLowerCase() !== email,
        )
        .map((t) => t.id),
    );
    const rules = new Map<string, EditRules>();
    for (const t of booked)
      if (!moved.has(t.id)) rules.set(t.id, await this.rules(t));

    const entries = [...rows.values()]
      .map((t) => ({
        edit: rules.has(t.id)
          ? {
              ...(rules.get(t.id) as EditRules),
              email: t.participants?.email ?? '',
              phone: t.participants?.phone ?? '',
            }
          : null,
        ticketNumber: t.ticket_number,
        status: t.status,
        name: t.attendee_name,
        bib: t.bib_number,
        ticketType: t.category?.label ?? null,
        ticketToken: handedOn.has(t.id) ? null : t.qr_token,
        certificates: handedOn.has(t.id) ? [] : (certificates.get(t.id) ?? []),
        event: {
          id: t.event?.id ?? null,
          name: t.event?.event_name ?? 'Event',
          date: t.event?.start_date ?? t.event?.event_date ?? null,
          city: t.event?.city ?? null,
          status: t.event?.status ?? null,
        },
      }))
      .sort((a, b) =>
        String(b.event.date ?? '').localeCompare(String(a.event.date ?? '')),
      );
    return { email, entries };
  }

  /**
   * The person who booked corrects one of their entries. Email and phone are saved at once. A name goes to the
   * organiser as a correction request, as it does everywhere else, so an entry cannot quietly change hands.
   */
  async update(authorization: string | undefined, dto: HubUpdateDto) {
    const email = await this.sessionEmail(authorization);
    const { data, error } = await this.supabase.client
      .from('tickets')
      .select(ENTRY_COLUMNS)
      .eq('qr_token', dto.ticketToken)
      .maybeSingle();
    if (error) this.fail('entry', error);
    const ticket = data as unknown as EntryRow | null;
    // An entry someone else booked answers like one that does not exist.
    if (!ticket || !bookedBy(ticket, email) || !ticket.participant_id)
      throw new NotFoundException('Entry not found');
    if (
      (await transferredTickets(this.supabase, this.logger, [ticket.id])).has(
        ticket.id,
      )
    )
      throw new ForbiddenException(
        'This entry was transferred to another person',
      );

    const current = ticket.participants;
    const name = dto.name?.trim();
    const contact: { email?: string; phone?: string } = {};
    if (dto.email && dto.email !== (current?.email ?? '').toLowerCase())
      contact.email = dto.email;
    if (dto.phone && dto.phone !== (current?.phone ?? ''))
      contact.phone = dto.phone;
    const rename =
      name && name !== (current?.full_name ?? ticket.attendee_name)
        ? name
        : null;
    if (!rename && !Object.keys(contact).length)
      throw new BadRequestException('Nothing was changed');

    const rules = await this.rules(ticket);
    if (rules.reason) throw new ForbiddenException(rules.reason);
    if ((rename && !rules.name) || (!rules.contact && contact.email))
      throw new ForbiddenException('The organiser has locked this detail');
    if (!rules.contact && contact.phone)
      throw new ForbiddenException('The organiser has locked this detail');

    if (rename) {
      const open = await this.supabase.client
        .from('registration_change_requests')
        .select('id')
        .eq('ticket_id', ticket.id)
        .eq('kind', 'name')
        .eq('status', 'pending')
        .limit(1);
      if (open.error) this.fail('name requests', open.error);
      if (open.data?.length) throw new ConflictException(WAITING);
    }
    if (rename) {
      const asked = await this.supabase.client
        .from('registration_change_requests')
        .insert({
          event_id: ticket.event_id,
          ticket_id: ticket.id,
          participant_id: ticket.participant_id,
          kind: 'name',
          from_value: current?.full_name ?? ticket.attendee_name,
          to_value: rename,
          note: 'Asked by the person who booked',
          status: 'pending',
          requested_by_user: null,
        });
      // The unique index catches two requests sent at the same moment.
      if (asked.error?.code === '23505') throw new ConflictException(WAITING);
      if (asked.error) this.fail('name request', asked.error);
    }
    if (Object.keys(contact).length) {
      const saved = await this.supabase.client
        .from('participants')
        .update(contact)
        .eq('id', ticket.participant_id)
        .eq('event_id', ticket.event_id);
      if (saved.error) this.fail('contact details', saved.error);
    }
    const organizerId = (ticket.event as { organizer_id?: string } | null)
      ?.organizer_id;
    if (organizerId && Object.keys(contact).length)
      await writeAudit(this.supabase, {
        organizerId,
        eventId: ticket.event_id,
        actorUserId: null,
        action: 'registration.contact_update',
        entityType: 'ticket',
        entityId: ticket.id,
        summary: 'The person who booked changed contact details',
        // Which details, never the values.
        changes: { fields: Object.keys(contact) },
      });
    return {
      saved: Object.keys(contact),
      nameRequested: Boolean(rename),
    };
  }

  /** Follows the organiser's settings: edits allowed, last day for changes, locked details, event state. */
  private async rules(ticket: EntryRow): Promise<EditRules> {
    const event = ticket.event;
    const last =
      dayOf(event?.end_date) ||
      dayOf(event?.start_date) ||
      dayOf(event?.event_date);
    if (!EDITABLE_STATUS.includes(ticket.status))
      return fixed('This entry can no longer be changed');
    if (event?.status === 'cancelled') return fixed('This event is cancelled');
    if (last && last < istToday(this.now())) return fixed('This event is over');
    const eventId = ticket.event_id as string;
    const { data, error } = await this.supabase.client
      .from('event_settings')
      .select('participants_can_edit, edit_locked_at')
      .eq('event_id', eventId)
      .maybeSingle<{
        participants_can_edit?: boolean | null;
        edit_locked_at?: string | null;
      }>();
    // Unlike a read-only page, a failed read here must not open editing.
    if (error) return fixed('Changes are not available right now');
    const lockedAt = data?.edit_locked_at;
    // The event row was read whole, so its last day for changes needs no second read.
    if (
      data?.participants_can_edit === false ||
      (lockedAt && Date.parse(lockedAt) <= this.now()) ||
      changesEnded(event?.changes_allowed_until, new Date(this.now()))
    )
      return fixed('The organiser has closed changes for this event');
    // Not lockedFields(): that one opens editing when the read fails.
    const locks = await this.supabase.client
      .from('event_settings')
      .select('locked_fields')
      .eq('event_id', eventId)
      .maybeSingle<{ locked_fields?: string[] | null }>();
    if (locks.error && !isMissingColumn(locks.error))
      return fixed('Changes are not available right now');
    const locked = locks.data?.locked_fields ?? [];
    const rules = {
      name: !locked.includes('name'),
      contact: !locked.includes('details'),
      reason: null,
    };
    return rules.name || rules.contact
      ? rules
      : fixed('The organiser has locked these details');
  }

  async signOut(authorization: string | undefined) {
    const token = bearer(authorization);
    if (token) {
      const { error } = await this.supabase.client
        .from('participant_sessions')
        .delete()
        .eq('token_hash', sha256(token));
      if (error) this.fail('sign out', error);
    }
    return { signedOut: true };
  }

  private async tickets(
    column: 'participant_id' | 'order_id',
    values: string[],
    into: Map<string, EntryRow>,
  ) {
    if (!values.length) return;
    const { data, error } = await this.supabase.client
      .from('tickets')
      .select(ENTRY_COLUMNS)
      .in(column, values)
      .limit(200);
    if (error) this.fail('tickets', error);
    for (const t of (data ?? []) as unknown as EntryRow[]) into.set(t.id, t);
  }

  private async sessionEmail(authorization: string | undefined) {
    const token = bearer(authorization);
    if (!token) throw new UnauthorizedException('Sign in with a code first');
    const { data, error } = await this.supabase.client
      .from('participant_sessions')
      .select('email, expires_at')
      .eq('token_hash', sha256(token))
      .maybeSingle<{ email: string; expires_at: string }>();
    if (error) this.fail('session lookup', error);
    if (!data || new Date(data.expires_at).getTime() <= this.now())
      throw new UnauthorizedException('Sign in with a code first');
    return data.email;
  }

  private async issue(email: string) {
    const emailHash = sha256(email);
    const hourAgo = new Date(this.now() - 3_600_000).toISOString();
    const recent = await this.supabase.client
      .from('participant_codes')
      .select('created_at')
      .eq('email_hash', emailHash)
      .gte('created_at', hourAgo)
      .order('created_at', { ascending: false })
      .limit(MAX_CODES_PER_HOUR);
    if (recent.error) throw new Error(recent.error.message);
    const rows = (recent.data ?? []) as { created_at: string }[];
    if (rows.length >= MAX_CODES_PER_HOUR) return;
    if (
      rows[0] &&
      this.now() - new Date(rows[0].created_at).getTime() < RESEND_AFTER_MS
    )
      return;
    if (!(await this.known(email))) return;

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const salt = randomBytes(16).toString('hex');
    const saved = await this.supabase.client.from('participant_codes').insert({
      email_hash: emailHash,
      salt,
      code_hash: hashCode(code, salt),
      expires_at: new Date(this.now() + CODE_TTL_MS).toISOString(),
      created_at: new Date(this.now()).toISOString(),
    });
    if (saved.error) throw new Error(saved.error.message);
    await this.mail.send({
      to: email,
      subject: 'Your sign-in code',
      text: `Your code is ${code}. It works for 10 minutes, once.\n\nEnter it at ${siteUrl()}/my-entries to see your entries. If you did not ask for it, ignore this message.`,
    });
    // Old rows are of no further use.
    const dayAgo = new Date(this.now() - 86_400_000).toISOString();
    await this.supabase.client
      .from('participant_codes')
      .delete()
      .lt('expires_at', dayAgo);
    await this.supabase.client
      .from('participant_sessions')
      .delete()
      .lt('expires_at', dayAgo);
  }

  private async known(email: string) {
    const [mine, bought] = await Promise.all([
      this.supabase.client
        .from('participants')
        .select('id, email')
        .ilike('email', exact(email))
        .limit(20),
      this.supabase.client
        .from('orders')
        .select('id, buyer_email')
        .ilike('buyer_email', exact(email))
        .limit(20),
    ]);
    return Boolean(
      ids(mine.data, 'email', email).length ||
      ids(bought.data, 'buyer_email', email).length,
    );
  }

  private fail(what: string, error: { code?: string; message: string }): never {
    this.logger.error(`${what} -> ${error.code ?? ''} ${error.message}`);
    throw new InternalServerErrorException('Could not complete the request');
  }
}

const bookedBy = (t: EntryRow, email: string) =>
  t.order?.buyer_email?.trim().toLowerCase() === email.toLowerCase();

/** The ids of the rows whose address really is this one. */
const ids = (rows: unknown, column: string, email: string) =>
  ((rows ?? []) as Record<string, unknown>[])
    .filter((r) => sameAddress(r[column], email))
    .map((r) => r.id as string);

function bearer(header: string | undefined): string | null {
  const m = /^Bearer ([a-f0-9]{64})$/.exec(header ?? '');
  return m ? m[1] : null;
}
