import {
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { OrganiserParticipantsService } from '../organiser-participants.service';
import type { MarkDto, MarksQueryDto } from './dto/event-day.dto';

const MARK_COLUMNS = 'ticket_id, item, state, at, by_user';
const HISTORY_LIMIT = 200;
const DEFAULT_LIMIT = 200;
const FALLBACK_LABEL = 'Volunteer';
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
    const existing = await this.current(dto.ticketId, dto.item);
    const now = new Date().toISOString();
    const log = (action: string) =>
      this.appendLog(eventId, dto, action, userId, now);
    const snapshot = (row: MarkRow | null): MarkView =>
      row
        ? this.view(row, labels)
        : {
            ticket_id: dto.ticketId,
            item: dto.item,
            state: 'undone',
            at: now,
            by_label: labels.get(userId) ?? FALLBACK_LABEL,
          };

    // A refused repeat scan is only written to the log; the state is left alone.
    if (dto.action === 'refused') {
      await log('refused');
      return { verdict: 'refused', mark: snapshot(existing) };
    }
    // Only paid entries are served. Pending ones are refused (checkin included) and logged.
    if (!LIVE_STATUSES.includes(ticket.status)) {
      await log('refused');
      return {
        verdict: 'refused',
        reason: 'payment_pending',
        mark: snapshot(existing),
      };
    }

    const wantDone = dto.action === 'done';
    if (wantDone ? existing?.state === 'done' : existing?.state !== 'done') {
      return { verdict: 'already', mark: snapshot(existing) };
    }

    if (dto.item === 'checkin') {
      await this.syncCheckIn(
        organizerId,
        ticket.status,
        dto.ticketId,
        wantDone,
        userId,
      );
    }
    const row: MarkRow = {
      ticket_id: dto.ticketId,
      item: dto.item,
      state: wantDone ? 'done' : 'undone',
      at: now,
      by_user: userId,
    };
    const { error } = await this.supabase.client
      .from('event_day_marks')
      .upsert({ ...row, event_id: eventId }, { onConflict: 'ticket_id,item' });
    if (error) this.fail('mark', error);
    await log(dto.action);
    return { verdict: 'ok', mark: this.view(row, labels) };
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
