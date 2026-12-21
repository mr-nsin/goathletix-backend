import {
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { checkInSlots, isMissingTable } from './workspace.logic';

interface DbError {
  code?: string;
  message: string;
}

const PAGE = 1000;
/** Pages read per list, so one very large event cannot hold a poll for long. 10 000 rows is far above any event here. */
const MAX_PAGES = 10;
const RECENT = 20;

/**
 * One read-only snapshot of an event on its day (permission checkin.read): who is in, how fast, which stations have served how
 * many people, and the latest activity. The check-in desk screens poll the same tables; this folds the answers into one call so a
 * control view polling every 10 seconds costs one request. Nothing is written.
 */
@Injectable()
export class WarRoomService {
  private readonly logger = new Logger(WarRoomService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async snapshot(organizerId: string, eventId: string) {
    const event = await this.requireEvent(organizerId, eventId);
    const [confirmed, checkedIn, noShow, pending, times, marks, recent] =
      await Promise.all([
        this.count(eventId, 'confirmed'),
        this.count(eventId, 'checked_in'),
        this.count(eventId, 'no_show'),
        this.count(eventId, 'reserved'),
        this.checkInTimes(eventId),
        this.stationMarks(eventId),
        this.recent(eventId),
      ]);
    const registered = confirmed + checkedIn + noShow;
    return {
      event: { id: event.id, name: event.event_name },
      registered,
      checked_in: checkedIn,
      not_arrived: confirmed,
      no_show: noShow,
      pending_payment: pending,
      check_in_percent:
        registered > 0 ? Math.round((checkedIn / registered) * 100) : 0,
      slots: checkInSlots(times),
      stations: marks.stations,
      recent: recent.rows,
      event_day_ready: marks.ready && recent.ready,
      server_time: new Date().toISOString(),
    };
  }

  private async requireEvent(organizerId: string, eventId: string) {
    const { data, error } = await this.supabase.client
      .from('events')
      .select('id, event_name')
      .eq('id', eventId)
      .eq('organizer_id', organizerId)
      .maybeSingle();
    if (error) this.fail('event', error);
    if (!data) throw new NotFoundException('Event not found');
    const found: unknown = data;
    return found as { id: string; event_name: string };
  }

  private async count(eventId: string, status: string): Promise<number> {
    const { count, error } = await this.supabase.client
      .from('tickets')
      .select('id', { count: 'exact', head: true })
      .eq('event_id', eventId)
      .eq('status', status);
    if (error) this.fail('count', error);
    return count ?? 0;
  }

  /** Check-in times come from the tickets themselves, so they are right even when a person was checked in outside the desk. */
  private async checkInTimes(eventId: string): Promise<string[]> {
    const out: string[] = [];
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const { data, error } = await this.supabase.client
        .from('tickets')
        .select('checked_in_at')
        .eq('event_id', eventId)
        .eq('status', 'checked_in')
        .not('checked_in_at', 'is', null)
        .order('checked_in_at', { ascending: true })
        .range(page * PAGE, page * PAGE + PAGE - 1);
      if (error) this.fail('check-in times', error);
      const rows = (data ?? []) as unknown as Array<{
        checked_in_at: string | null;
      }>;
      for (const r of rows) if (r.checked_in_at) out.push(r.checked_in_at);
      if (rows.length < PAGE) break;
    }
    return out;
  }

  /** Done marks per station (kit, medal, refreshments, ...). The check-in item is shown as checked_in, so it is left out here. */
  private async stationMarks(eventId: string) {
    const totals = new Map<string, number>();
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const { data, error } = await this.supabase.client
        .from('event_day_marks')
        .select('item')
        .eq('event_id', eventId)
        .eq('state', 'done')
        .order('at', { ascending: true })
        .range(page * PAGE, page * PAGE + PAGE - 1);
      if (error) {
        if (isMissingTable(error)) return { stations: [], ready: false };
        this.fail('station marks', error);
      }
      const rows = (data ?? []) as unknown as Array<{ item: string }>;
      for (const r of rows) {
        if (r.item === 'checkin') continue;
        totals.set(r.item, (totals.get(r.item) ?? 0) + 1);
      }
      if (rows.length < PAGE) break;
    }
    return {
      stations: [...totals.entries()]
        .map(([item, done]) => ({ item, done }))
        .sort((a, b) => a.item.localeCompare(b.item)),
      ready: true,
    };
  }

  private async recent(eventId: string) {
    const { data, error } = await this.supabase.client
      .from('event_day_log')
      .select('ticket_id, action, item, at, by_user')
      .eq('event_id', eventId)
      .order('at', { ascending: false })
      .limit(RECENT);
    if (error) {
      if (isMissingTable(error)) return { rows: [], ready: false };
      this.fail('recent activity', error);
    }
    const log = (data ?? []) as unknown as Array<{
      ticket_id: string;
      action: string;
      item: string;
      at: string;
      by_user: string | null;
    }>;
    const [people, staff] = await Promise.all([
      this.names(
        'tickets',
        'id, attendee_name',
        'id',
        log.map((l) => l.ticket_id),
        'attendee_name',
        eventId,
      ),
      this.names(
        'profiles',
        'id, full_name',
        'id',
        log.map((l) => l.by_user),
        'full_name',
      ),
    ]);
    return {
      ready: true,
      rows: log.map((l) => ({
        at: l.at,
        action: l.action,
        item: l.item,
        person: people.get(l.ticket_id) ?? 'A participant',
        by_label: (l.by_user && staff.get(l.by_user)) || 'Volunteer',
      })),
    };
  }

  /** id -> display name. An email is never used as a name. Best effort: a failed lookup leaves the fallback label. */
  private async names(
    table: string,
    select: string,
    idColumn: string,
    ids: Array<string | null>,
    nameColumn: string,
    eventId?: string,
  ) {
    const out = new Map<string, string>();
    const unique = [...new Set(ids.filter((i): i is string => !!i))];
    if (!unique.length) return out;
    let request = this.supabase.client
      .from(table)
      .select(select)
      .in(idColumn, unique);
    if (eventId) request = request.eq('event_id', eventId);
    const { data, error } = await request;
    if (error) {
      this.logger.warn(`names ${table} -> ${error.code ?? 'error'}`);
      return out;
    }
    for (const row of (data ?? []) as unknown as Array<
      Record<string, string | null>
    >) {
      const name = row[nameColumn]?.trim();
      if (name && !name.includes('@') && row[idColumn])
        out.set(row[idColumn], name);
    }
    return out;
  }

  private fail(action: string, error: DbError): never {
    this.logger.error(`war room ${action} -> ${error.message}`);
    throw new InternalServerErrorException('Could not load the war room');
  }
}
