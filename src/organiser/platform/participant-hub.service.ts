import { Injectable, Logger } from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { failWith, ID_CHUNK, pageAll } from '../growth/growth.shared';

const MAX_EVENTS = 500;

interface EventRow {
  id: string;
  event_name: string | null;
}
interface TicketStatusRow {
  event_id: string;
  status: string;
}

export interface ParticipantHubEventSummary {
  eventId: string;
  eventName: string | null;
  total: number;
  confirmed: number;
  checked_in: number;
  pending_approval: number;
}

export interface ParticipantHubSummary {
  total: number;
  by_event: ParticipantHubEventSummary[];
}

const CONFIRMED = new Set(['confirmed', 'checked_in']);
const CHECKED_IN = new Set(['checked_in']);
const PENDING = new Set(['reserved', 'pending', 'awaiting_approval']);

/**
 * Participant hub summary: a thin counts-and-links view over this organiser's tickets. Reads only, no new
 * tables. The signed-in Participants page already does the work; this page is a scannable overview.
 */
@Injectable()
export class ParticipantHubService {
  private readonly logger = new Logger(ParticipantHubService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async summary(organizerId: string): Promise<ParticipantHubSummary> {
    const events = await this.events(organizerId);
    if (events.length === 0) return { total: 0, by_event: [] };

    const ids = events.map((e) => e.id);
    const byEvent = new Map<string, ParticipantHubEventSummary>();
    for (const e of events) {
      byEvent.set(e.id, {
        eventId: e.id,
        eventName: e.event_name,
        total: 0,
        confirmed: 0,
        checked_in: 0,
        pending_approval: 0,
      });
    }

    for (let i = 0; i < ids.length; i += ID_CHUNK) {
      const chunk = ids.slice(i, i + ID_CHUNK);
      const { rows } = await pageAll<TicketStatusRow>(
        this.logger,
        'load tickets',
        (from, to) =>
          this.supabase.client
            .from('tickets')
            .select('event_id, status')
            .in('event_id', chunk)
            .order('id', { ascending: true })
            .range(from, to),
      );
      for (const r of rows) {
        const row = byEvent.get(r.event_id);
        if (!row) continue;
        row.total += 1;
        if (CONFIRMED.has(r.status)) row.confirmed += 1;
        if (CHECKED_IN.has(r.status)) row.checked_in += 1;
        if (PENDING.has(r.status)) row.pending_approval += 1;
      }
    }

    const by_event = [...byEvent.values()].sort((a, b) => b.total - a.total);
    const total = by_event.reduce((n, e) => n + e.total, 0);
    return { total, by_event };
  }

  private async events(organizerId: string): Promise<EventRow[]> {
    const { data, error } = await this.supabase.client
      .from('events')
      .select('id, event_name')
      .eq('organizer_id', organizerId)
      .order('created_at', { ascending: false })
      .range(0, MAX_EVENTS - 1);
    if (error) failWith(this.logger, 'load the events', error);
    return data ?? [];
  }
}
