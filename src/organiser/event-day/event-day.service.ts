import {
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import {
  LIST_COLUMNS,
  OrganiserParticipantsService,
  toParticipant,
  type ListRow,
} from '../organiser-participants.service';
import type {
  MarkDto,
  MarksQueryDto,
  PeopleQueryDto,
} from './dto/event-day.dto';

const MARK_COLUMNS = 'ticket_id, item, state, at, by_user';
const HISTORY_LIMIT = 200;
const DEFAULT_LIMIT = 200;
const FALLBACK_LABEL = 'Volunteer';
const PEOPLE_LIMIT = 500;
/** Re-probe for the SQL function this often once it was found missing. */
const FUNCTION_RETRY_MS = 60_000;
/** Statuses that can never be marked on the day. */
const DEAD_STATUSES = ['cancelled', 'refunded', 'transferred'];
/** Statuses where an entry is paid and present on the list. */
const LIVE_STATUSES = ['confirmed', 'checked_in'];

interface DbError {
  code?: string;
  message: string;
}

interface MarkRow {
  ticket_id: string;
  item: string;
  state: 'done' | 'undone';
  at: string;
  by_user: string | null;
}

interface LogRow {
  action: string;
  item: string;
  at: string;
  note: string | null;
  by_user: string | null;
  device_id: string | null;
}

export type MarkView = {
  ticket_id: string;
  item: string;
  state: 'done' | 'undone';
  at: string;
  by_label: string;
};

/**
 * Event-day marks: one shared truth per (ticket, item) so several volunteers on several devices agree.
 * Tables `event_day_marks` and `event_day_log` live in supabase/pending until the owner applies them,
 * so a missing table answers 503 rather than a 500.
 */
@Injectable()
export class EventDayService {
  private readonly logger = new Logger(EventDayService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly participants: OrganiserParticipantsService,
  ) {}

  async marks(organizerId: string, eventId: string, query: MarksQueryDto) {
    await this.requireEvent(organizerId, eventId);
    const page = query.page ?? 1;
    const limit = query.limit ?? DEFAULT_LIMIT;
    let request = this.supabase.client
      .from('event_day_marks')
      .select(MARK_COLUMNS, { count: 'exact' })
      .eq('event_id', eventId);
    if (query.since) request = request.gt('at', query.since);
    const { data, error, count } = await request
      .order('at', { ascending: true })
      .range((page - 1) * limit, page * limit - 1);
    if (error) this.fail('marks', error);
    const rows = (data ?? []) as MarkRow[];
    const labels = await this.labels(rows.map((r) => r.by_user));
    const total = count ?? rows.length;
    return {
      data: rows.map((r) => this.view(r, labels)),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
      server_time: new Date().toISOString(),
    };
  }

  async mark(
    organizerId: string,
    eventId: string,
    userId: string,
    dto: MarkDto,
  ) {
    await this.requireEvent(organizerId, eventId);
    const ticket = await this.requireTicket(eventId, dto.ticketId);
    if (DEAD_STATUSES.includes(ticket.status)) {
      throw new ConflictException({
        code: 'ticket_not_markable',
        message: `This entry is ${ticket.status}`,
      });
    }
    const labels = await this.labels([userId]);
    const now = new Date().toISOString();
    const log = (action: string) =>
      this.appendLog(eventId, dto, action, userId, now);
    const snapshot = (
      row: MarkRow | null,
      names: Map<string, string> = labels,
    ): MarkView =>
      row
        ? this.view(row, names)
        : {
            ticket_id: dto.ticketId,
            item: dto.item,
            state: 'undone',
            at: now,
            by_label: names.get(userId) ?? FALLBACK_LABEL,
          };

    // A refused repeat scan is only written to the log; the state is left alone.
    if (dto.action === 'refused') {
      await log('refused');
      const existing = await this.current(dto.ticketId, dto.item);
      return { verdict: 'refused', mark: snapshot(existing) };
    }
    // Only paid entries are served. Pending ones are refused (checkin included) and logged.
    if (!LIVE_STATUSES.includes(ticket.status)) {
      await log('refused');
      const existing = await this.current(dto.ticketId, dto.item);
      return {
        verdict: 'refused',
        reason: 'payment_pending',
        mark: snapshot(existing),
      };
    }

    const wantDone = dto.action === 'done';
    const outcome = await this.applyMark(eventId, userId, dto, now);
    const who = await this.labels([userId, outcome.mark?.by_user ?? null]);
    if (outcome.verdict === 'already') {
      return { verdict: 'already', mark: snapshot(outcome.mark, who) };
    }
    // Idempotent, so a replay of an answered mark repairs a ticket the first attempt did not finish.
    if (dto.item === 'checkin') {
      await this.syncCheckIn(
        organizerId,
        ticket.status,
        dto.ticketId,
        wantDone,
        userId,
      );
    }
    return {
      verdict: 'ok',
      ...(outcome.replay ? { replay: true } : {}),
      mark: snapshot(outcome.mark, who),
    };
  }

  /**
   * People on the desk, one page at a time, keyset on ticket id (stable while new entries arrive). `next_cursor` is null on the last
   * page. `total` is counted on the first page only. `q` searches name, bib and phone on the server.
   */
  async people(organizerId: string, eventId: string, query: PeopleQueryDto) {
    await this.requireEvent(organizerId, eventId);
    const limit = Math.min(query.limit ?? PEOPLE_LIMIT, PEOPLE_LIMIT);
    let request = this.supabase.client
      .from('tickets')
      .select(LIST_COLUMNS, query.cursor ? undefined : { count: 'exact' })
      .eq('event_id', eventId)
      .eq('events.organizer_id', organizerId);
    const term = (query.q ?? '').replace(/[,()*%"\\]+/g, ' ').trim();
    if (term) {
      request = request.or(
        ['attendee_name', 'bib_number', 'attendee_phone']
          .map((column) => `${column}.ilike.*${term}*`)
          .join(','),
      );
    }
    if (query.cursor) request = request.gt('id', query.cursor);
    const { data, error, count } = await request
      .order('id', { ascending: true })
      .limit(limit + 1);
    if (error) this.fail('people', error);
    const rows = ((data ?? []) as unknown as ListRow[]).slice();
    const more = rows.length > limit;
    const page = more ? rows.slice(0, limit) : rows;
    return {
      data: page.map(toParticipant),
      next_cursor: more ? page[page.length - 1].id : null,
      ...(query.cursor ? {} : { total: count ?? page.length }),
    };
  }

  /**
   * One atomic state change. Uses the SQL function `mark_event_day` (INSERT ... ON CONFLICT, idempotent on the client mark id) when it
   * exists; otherwise conditional statements that give the same one-winner result without replay. The first miss is logged once.
   */
  private async applyMark(
    eventId: string,
    userId: string,
    dto: MarkDto,
    at: string,
  ): Promise<{
    verdict: 'ok' | 'already';
    replay?: boolean;
    mark: MarkRow | null;
  }> {
    if (!this.functionMissingSince || this.canReprobe()) {
      const res = await this.supabase.client.rpc('mark_event_day', {
        p_event_id: eventId,
        p_ticket_id: dto.ticketId,
        p_item: dto.item,
        p_action: dto.action,
        p_user: userId,
        p_client_mark_id: dto.clientMarkId ?? null,
        p_note: dto.note ?? null,
        p_device_id: dto.deviceId ?? null,
        p_at: at,
      });
      const error = res.error as DbError | null;
      const data: unknown = res.data;
      if (!error) {
        this.functionMissingSince = 0;
        const out = data as {
          verdict: 'ok' | 'already';
          replay?: boolean;
          mark: MarkRow | null;
        };
        return {
          verdict: out.verdict,
          replay: out.replay === true,
          mark: out.mark,
        };
      }
      if (error.code !== 'PGRST202' && error.code !== '42883') {
        this.fail('mark', error);
      }
      if (!this.functionMissingSince) {
        this.logger.warn(
          'mark_event_day() is not applied (supabase/pending/20261218000004_event_day_robustness.sql); using the code fallback, retries are not replayed',
        );
      }
      this.functionMissingSince = Date.now();
    }
    return this.applyMarkFallback(eventId, userId, dto, at);
  }

  private functionMissingSince = 0;

  private canReprobe() {
    return Date.now() - this.functionMissingSince > FUNCTION_RETRY_MS;
  }

  /** Atomic without the function: the insert or the conditional update succeeds for exactly one caller. */
  private async applyMarkFallback(
    eventId: string,
    userId: string,
    dto: MarkDto,
    at: string,
  ): Promise<{ verdict: 'ok' | 'already'; mark: MarkRow | null }> {
    const client = this.supabase.client;
    let won: MarkRow | null = null;
    if (dto.action === 'done') {
      const inserted = await client
        .from('event_day_marks')
        .upsert(
          {
            event_id: eventId,
            ticket_id: dto.ticketId,
            item: dto.item,
            state: 'done',
            at,
            by_user: userId,
          },
          { onConflict: 'ticket_id,item', ignoreDuplicates: true },
        )
        .select(MARK_COLUMNS);
      if (inserted.error) this.fail('mark', inserted.error);
      won = this.firstRow(inserted.data);
    }
    const from = dto.action === 'done' ? 'undone' : 'done';
    if (!won) {
      const updated = await client
        .from('event_day_marks')
        .update({
          state: dto.action === 'done' ? 'done' : 'undone',
          at,
          by_user: userId,
        })
        .eq('ticket_id', dto.ticketId)
        .eq('item', dto.item)
        .eq('state', from)
        .select(MARK_COLUMNS);
      if (updated.error) this.fail('mark', updated.error);
      won = this.firstRow(updated.data);
    }
    if (!won) {
      return {
        verdict: 'already',
        mark: await this.current(dto.ticketId, dto.item),
      };
    }
    await this.appendLog(eventId, dto, dto.action, userId, at);
    return { verdict: 'ok', mark: won };
  }

  private firstRow(data: unknown): MarkRow | null {
    const rows = (data ?? []) as MarkRow[];
    return rows.length ? rows[0] : null;
  }

  async history(organizerId: string, eventId: string, ticketId: string) {
    await this.requireEvent(organizerId, eventId);
    await this.requireTicket(eventId, ticketId);
    const { data, error } = await this.supabase.client
      .from('event_day_log')
      .select('action, item, at, note, by_user, device_id')
      .eq('event_id', eventId)
      .eq('ticket_id', ticketId)
      .order('at', { ascending: false })
      .limit(HISTORY_LIMIT);
    if (error) this.fail('history', error);
    const rows = (data ?? []) as LogRow[];
    const labels = await this.labels(rows.map((r) => r.by_user));
    return rows.map((r) => ({
      action: r.action,
      item: r.item,
      at: r.at,
      note: r.note,
      by_label: (r.by_user && labels.get(r.by_user)) || FALLBACK_LABEL,
      device_id: r.device_id,
    }));
  }

  /** Reuses the participant PATCH so ticket status and checked_in_at follow one rule. */
  private async syncCheckIn(
    organizerId: string,
    status: string,
    ticketId: string,
    checkedIn: boolean,
    userId: string,
  ) {
    const alreadyThere = (status === 'checked_in') === checkedIn;
    if (!alreadyThere) {
      await this.participants.update(organizerId, ticketId, { checkedIn });
    }
    const { error } = await this.supabase.client
      .from('tickets')
      .update({ checked_in_by: checkedIn ? userId : null })
      .eq('id', ticketId);
    if (error) this.fail('checked_in_by', error);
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

  private async requireTicket(eventId: string, ticketId: string) {
    const { data, error } = await this.supabase.client
      .from('tickets')
      .select('id, status')
      .eq('id', ticketId)
      .eq('event_id', eventId)
      .maybeSingle();
    if (error) this.fail('ticket', error);
    if (!data) throw new NotFoundException('Participant not found');
    const found: unknown = data;
    return found as { id: string; status: string };
  }

  private async current(ticketId: string, item: string) {
    const { data, error } = await this.supabase.client
      .from('event_day_marks')
      .select(MARK_COLUMNS)
      .eq('ticket_id', ticketId)
      .eq('item', item)
      .maybeSingle();
    if (error) this.fail('current', error);
    const found: unknown = data;
    return (found as MarkRow | null) ?? null;
  }

  private async appendLog(
    eventId: string,
    dto: MarkDto,
    action: string,
    userId: string,
    at: string,
  ) {
    const { error } = await this.supabase.client.from('event_day_log').insert({
      event_id: eventId,
      ticket_id: dto.ticketId,
      item: dto.item,
      action,
      note: dto.note ?? null,
      device_id: dto.deviceId ?? null,
      by_user: userId,
      at,
    });
    if (error) this.fail('log', error);
  }

  /** Display names only. An email is never used as a label. */
  private async labels(ids: Array<string | null>) {
    const unique = [...new Set(ids.filter((i): i is string => !!i))];
    const labels = new Map<string, string>();
    if (!unique.length) return labels;
    const { data, error } = await this.supabase.client
      .from('profiles')
      .select('id, full_name')
      .in('id', unique);
    if (error) {
      this.logger.warn(`labels -> ${error.message}`);
      return labels;
    }
    for (const p of (data ?? []) as Array<{
      id: string;
      full_name: string | null;
    }>) {
      const name = p.full_name?.trim();
      if (name && !name.includes('@')) labels.set(p.id, name);
    }
    return labels;
  }

  private view(row: MarkRow, labels: Map<string, string>): MarkView {
    return {
      ticket_id: row.ticket_id,
      item: row.item,
      state: row.state,
      at: row.at,
      by_label: (row.by_user && labels.get(row.by_user)) || FALLBACK_LABEL,
    };
  }

  private fail(action: string, error: DbError): never {
    if (error.code === '42P01' || error.code === 'PGRST205') {
      throw new ServiceUnavailableException(
        'Event day tables have not been created yet',
      );
    }
    this.logger.error(`${action} -> ${error.message}`);
    throw new InternalServerErrorException('Could not complete that request');
  }
}
