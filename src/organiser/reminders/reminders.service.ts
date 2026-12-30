import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { MailService } from '../../common/mail/mail.service';
import { reminderMessage, siteUrl } from '../../common/mail/templates';
import { emailOptOuts } from '../../common/opt-outs';
import { qrPayload } from '../../registrations/registrations.logic';
import { SupabaseService } from '../../supabase.service';
import {
  createUnsubscribeToken,
  normaliseRecipient,
} from '../communications/unsubscribe-token';
import { dayDiff, dayOf, istToday } from '../event-lifecycle.logic';
import {
  assertEvent,
  failWith,
  ID_CHUNK,
  isMissing,
  pageAll,
  typed,
} from '../growth/growth.shared';
import type { SaveRemindersDto } from './reminders.dto';

const NOT_SET_UP =
  'Reminders are not set up yet. They will work once the database update is applied.';
/** No reminders in the middle of the night (India time). */
export const SEND_FROM_HOUR = 8;
/** One round sends at most this many; the next round carries on. */
export const MAX_PER_ROUND = 500;
export const MAX_SEND_ATTEMPTS = 3;
/** No reminder goes out for an event in one of these states. */
const SILENT = new Set(['cancelled', 'postponed', 'completed']);

interface Setting {
  event_id: string;
  organizer_id: string;
  days: number[];
}

type EventRow = Record<string, unknown> & {
  id: string;
  organizer_id: string;
};

interface TicketRow {
  id: string;
  ticket_number: string | null;
  qr_token: string;
  attendee_name: string | null;
  attendee_email: string | null;
  participants: { full_name: string | null; email: string | null } | null;
  orders: { buyer_email: string | null; buyer_name: string | null } | null;
}

interface Person {
  email: string;
  name: string;
  tickets: {
    id: string;
    name: string;
    number: string;
    url: string;
    qr: string;
  }[];
}

interface Send {
  claim_key: string;
  status: 'sending' | 'sent' | 'failed' | 'skipped' | 'opted_out';
  attempts: number;
}

const text = (v: unknown) => (typeof v === 'string' ? v : '');
const istHour = (now: number) => new Date(now + 330 * 60_000).getUTCHours();

/** `06:30:00` -> `06:30`. */
const clock = (v: unknown) => /^\d{2}:\d{2}/.exec(text(v))?.[0] ?? null;

/**
 * Reminder emails before an event. The organiser switches them on per event and picks the days. Each entry is
 * reminded once per day choice and event date: its row in event_reminder_sends is inserted before the mail is sent,
 * and the key is unique, so a repeated or parallel round, or a changed address, cannot send again. Entries sharing
 * an address go into one mail.
 */
@Injectable()
export class RemindersService {
  private readonly logger = new Logger(RemindersService.name);
  private running = false;
  /** Replaced in tests. */
  now = () => Date.now();

  constructor(
    private readonly supabase: SupabaseService,
    private readonly mail: MailService,
  ) {}

  /** Mail needs SMTP and, so that every reminder can be stopped, the unsubscribe secret. */
  private emailReady() {
    return this.mail.configured() && Boolean(process.env.UNSUBSCRIBE_SECRET);
  }

  async get(organizerId: string, eventId: string) {
    await assertEvent(this.supabase, this.logger, organizerId, eventId);
    const { data, error } = await this.supabase.client
      .from('event_reminders')
      .select('enabled, days')
      .eq('event_id', eventId)
      .eq('organizer_id', organizerId)
      .maybeSingle<{ enabled: boolean; days: number[] }>();
    const base = { enabled: false, days: [] as number[] };
    if (error) {
      if (isMissing(error))
        return { ...base, ready: false, email_ready: this.emailReady() };
      failWith(this.logger, 'load the reminders', error);
    }
    return {
      enabled: data?.enabled ?? base.enabled,
      days: data?.days ?? base.days,
      ready: true,
      email_ready: this.emailReady(),
    };
  }

  async save(
    organizerId: string,
    eventId: string,
    userId: string,
    dto: SaveRemindersDto,
  ) {
    if (dto.enabled && dto.days.length === 0)
      throw new BadRequestException('Choose at least one day');
    const current = await this.get(organizerId, eventId);
    if (!current.ready) throw new ServiceUnavailableException(NOT_SET_UP);
    const row = {
      enabled: dto.enabled,
      days: [...dto.days].sort((a, b) => b - a),
      updated_by: userId,
      updated_at: new Date(this.now()).toISOString(),
    };
    const updated = await this.supabase.client
      .from('event_reminders')
      .update(row)
      .eq('event_id', eventId)
      .eq('organizer_id', organizerId)
      .select('event_id');
    if (updated.error)
      failWith(this.logger, 'save the reminders', updated.error);
    if (!updated.data?.length) {
      const added = await this.supabase.client
        .from('event_reminders')
        .insert({ event_id: eventId, organizer_id: organizerId, ...row });
      if (added.error) failWith(this.logger, 'save the reminders', added.error);
    }
    return { ...current, enabled: row.enabled, days: row.days };
  }

  /** One round. Never throws; a round still running is not doubled. Returns the mails sent. */
  async runDue(): Promise<number> {
    if (this.running || istHour(this.now()) < SEND_FROM_HOUR) return 0;
    this.running = true;
    const budget = { left: MAX_PER_ROUND, sent: 0 };
    try {
      const { rows } = await pageAll<Setting>(
        this.logger,
        'load the reminders',
        (from, to) =>
          this.supabase.client
            .from('event_reminders')
            .select('event_id, organizer_id, days')
            .eq('enabled', true)
            .order('event_id')
            .range(from, to),
      );
      const today = istToday(this.now());
      for (let i = 0; i < rows.length; i += ID_CHUNK) {
        const chunk = rows.slice(i, i + ID_CHUNK);
        const events = await this.supabase.client
          .from('events')
          .select('*')
          .in(
            'id',
            chunk.map((s) => s.event_id),
          );
        if (events.error) throw new Error(events.error.message);
        for (const event of typed<EventRow[]>(events.data ?? [])) {
          const setting = chunk.find((s) => s.event_id === event.id);
          if (!setting || setting.organizer_id !== event.organizer_id) continue;
          const due = this.dueDay(event, setting.days, today);
          if (due === null || budget.left <= 0) continue;
          await this.remind(event, due, budget).catch((e: unknown) =>
            this.logger.error(`reminders for ${event.id}: ${String(e)}`),
          );
        }
      }
    } catch (e) {
      // A missing table is normal until the database update is applied.
      this.logger.warn(`reminder round: ${String(e)}`);
    } finally {
      this.running = false;
    }
    return budget.sent;
  }

  /** The chosen "days before" that falls today, or null. */
  private dueDay(
    event: EventRow,
    days: number[],
    today: string,
  ): number | null {
    const date = dayOf(event.start_date) || dayOf(event.event_date);
    if (!date || SILENT.has(text(event.status)) || event.deleted_at)
      return null;
    if (
      typeof event.publication_status === 'string' &&
      event.publication_status !== 'published'
    )
      return null;
    const until = dayDiff(today, date);
    return days.includes(until) ? until : null;
  }

  private async remind(
    event: EventRow,
    daysBefore: number,
    budget: { left: number; sent: number },
  ) {
    const date = dayOf(event.start_date) || dayOf(event.event_date);
    const people = await this.people(event.id);
    const prefix = `${event.id}:${daysBefore}:${date}:`;
    const existing = await pageAll<Send>(
      this.logger,
      'load sent reminders',
      (from, to) =>
        this.supabase.client
          .from('event_reminder_sends')
          .select('claim_key, status, attempts')
          .eq('event_id', event.id)
          .eq('days_before', daysBefore)
          .order('claim_key')
          .range(from, to),
    );
    const sends = new Map(existing.rows.map((s) => [s.claim_key, s]));
    const out = await emailOptOuts(
      this.supabase,
      this.logger,
      event.organizer_id,
    );
    const ready = this.emailReady();
    for (const person of people) {
      if (budget.left <= 0) return;
      const pending = person.tickets.filter((t) => {
        const before = sends.get(prefix + t.id);
        return (
          !before ||
          (ready &&
            (before.status === 'skipped' ||
              (before.status === 'failed' &&
                before.attempts < MAX_SEND_ATTEMPTS)))
        );
      });
      if (!pending.length) continue;
      const status = out.has(normaliseRecipient('email', person.email))
        ? 'opted_out'
        : ready
          ? 'sending'
          : 'skipped';
      const claimed: typeof pending = [];
      for (const t of pending) {
        const key = prefix + t.id;
        const won = await this.claim(
          key,
          event.id,
          t.id,
          daysBefore,
          status,
          sends.get(key),
        );
        if (won) claimed.push(t);
        // Entries are claimed in id order: losing the first means another server has this person.
        else if (!claimed.length) break;
      }
      if (!claimed.length || status === 'opted_out') continue;
      budget.left -= 1;
      const message = reminderMessage({
        name: person.name,
        event: text(event.event_name) || 'Your event',
        date,
        daysUntil: daysBefore,
        place: [event.venue, event.city].map(text).filter(Boolean).join(', '),
        reportingTime: clock(event.reporting_time),
        tickets: claimed,
      });
      const result =
        status === 'sending'
          ? await this.send(event.organizer_id, person.email, message)
          : {
              status: 'skipped' as const,
              error: 'email is not switched on',
            };
      if (status === 'sending') {
        const saved = await this.supabase.client
          .from('event_reminder_sends')
          .update({
            status: result.status,
            sent_at:
              result.status === 'sent'
                ? new Date(this.now()).toISOString()
                : null,
          })
          .in(
            'claim_key',
            claimed.map((t) => prefix + t.id),
          );
        // The rows stay 'sending' and are never retried: better one mail too few than two.
        if (saved.error)
          this.logger.warn(`reminder not marked for event ${event.id}`);
      } else this.logger.log(`reminder skipped: email is not switched on`);
      if (result.status === 'sent') budget.sent += 1;
      await this.log(event, claimed[0].id, person.email, message, result);
    }
  }

  /** True when this process owns the send. */
  private async claim(
    key: string,
    eventId: string,
    ticketId: string,
    daysBefore: number,
    status: Send['status'],
    before: Send | undefined,
  ) {
    const table = () => this.supabase.client.from('event_reminder_sends');
    if (!before) {
      const { error } = await table().insert({
        claim_key: key,
        event_id: eventId,
        ticket_id: ticketId,
        days_before: daysBefore,
        status,
        attempts: status === 'sending' ? 1 : 0,
      });
      if (!error) return true;
      if (error.code === '23505') return false;
      throw new Error(error.message);
    }
    const { data, error } = await table()
      .update({
        status,
        attempts: before.attempts + (status === 'sending' ? 1 : 0),
      })
      .eq('claim_key', key)
      .eq('status', before.status)
      .eq('attempts', before.attempts)
      .select('claim_key');
    if (error) throw new Error(error.message);
    return Boolean(data?.length);
  }

  private async people(eventId: string): Promise<Person[]> {
    const { rows, truncated } = await pageAll<unknown>(
      this.logger,
      'load the entries',
      (from, to) =>
        this.supabase.client
          .from('tickets')
          .select(
            'id, ticket_number, qr_token, attendee_name, attendee_email, participants(full_name, email), orders(buyer_email, buyer_name)',
          )
          .eq('event_id', eventId)
          .in('status', ['confirmed', 'checked_in'])
          .order('id')
          .range(from, to),
    );
    if (truncated) this.logger.warn(`event ${eventId}: too many entries`);
    const people = new Map<string, Person>();
    for (const t of typed<TicketRow[]>(rows)) {
      const own = (t.participants?.email || t.attendee_email)?.trim();
      const email = (own || t.orders?.buyer_email?.trim())?.toLowerCase();
      if (!email) continue;
      const name = t.participants?.full_name || t.attendee_name || 'there';
      const person = people.get(email) ?? {
        email,
        name: own ? name : (t.orders?.buyer_name ?? name),
        tickets: [],
      };
      person.tickets.push({
        id: t.id,
        name,
        number: t.ticket_number ?? '',
        url: `${siteUrl()}/t/${t.qr_token}`,
        qr: qrPayload(t.qr_token),
      });
      people.set(email, person);
    }
    return [...people.values()];
  }

  private send(
    organizerId: string,
    email: string,
    message: ReturnType<typeof reminderMessage>,
  ) {
    const token = createUnsubscribeToken(
      process.env.UNSUBSCRIBE_SECRET as string,
      { o: organizerId, c: 'email', r: normaliseRecipient('email', email) },
    );
    const api = process.env.API_URL?.trim().replace(/\/+$/, '');
    return this.mail.send({
      to: email,
      ...message,
      unsubscribeUrl: `${siteUrl()}/unsubscribe/${token}`,
      ...(api ? { unsubscribePostUrl: `${api}/unsubscribe/${token}` } : {}),
    });
  }

  private async log(
    event: EventRow,
    ticketId: string,
    recipient: string,
    message: ReturnType<typeof reminderMessage>,
    result: { status: string; error?: string },
  ) {
    const { error } = await this.supabase.client
      .from('notification_log')
      .insert({
        organizer_id: event.organizer_id,
        event_id: event.id,
        ticket_id: ticketId,
        channel: 'email',
        kind: 'reminder',
        recipient,
        subject: message.subject.slice(0, 300),
        // Ticket links are private: the log keeps the wording only.
        body: message.text
          .replace(/https?:\/\/\S+/g, '[private link]')
          .slice(0, 4000),
        status: result.status,
        error: result.error ?? null,
        provider: result.status === 'sent' ? 'smtp' : null,
        attempts: result.status === 'skipped' ? 0 : 1,
        sent_at:
          result.status === 'sent' ? new Date(this.now()).toISOString() : null,
      });
    if (error)
      this.logger.warn(`notification_log: ${error.code ?? error.message}`);
  }
}
