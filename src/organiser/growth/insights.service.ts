import {
  Injectable,
  Logger,
  UnprocessableEntityException,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { ClickTrackingService } from './click-tracking.service';
import { isDayString } from '../reports/reports.logic';
import type { InsightsQueryDto } from './growth.dto';
import {
  ID_CHUNK,
  assertEvent,
  failWith,
  isMissing,
  pageAll,
  type Page,
} from './growth.shared';
import {
  computeInsights,
  type InsightLink,
  type InsightOrder,
  type InsightTicket,
} from './growth.logic';

const MAX_EVENTS = 500;

/**
 * Real aggregates from the organiser's own tickets, participants and orders. Nothing is invented: a figure the data cannot give
 * (page views when the counter is zero, a city nobody typed) is left out and the screen says so.
 */
@Injectable()
export class InsightsService {
  private readonly logger = new Logger(InsightsService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly clickTracking: ClickTrackingService,
  ) {}

  async insights(organizerId: string, query: InsightsQueryDto) {
    if (query.from && !isDayString(query.from))
      throw new UnprocessableEntityException('from is not a real date');
    if (query.to && !isDayString(query.to))
      throw new UnprocessableEntityException('to is not a real date');
    if (query.from && query.to && query.from > query.to)
      throw new UnprocessableEntityException('from is after to');

    if (query.eventId)
      await assertEvent(this.supabase, this.logger, organizerId, query.eventId);

    const events = await this.events(organizerId);
    const allIds = events.map((e) => e.id);
    const scopeIds = query.eventId ? [query.eventId] : allIds;
    if (allIds.length === 0 || scopeIds.length === 0)
      return {
        ...this.empty(),
        events_in_scope: 0,
        truncated: false,
        clicks: await this.clickTracking.read([], query.from, query.to),
      };

    const tickets: InsightTicket[] = [];
    const orders: InsightOrder[] = [];
    const labels: Record<string, string> = {};
    let truncated = events.length >= MAX_EVENTS;
    let sourceReady = true;

    for (let i = 0; i < allIds.length; i += ID_CHUNK) {
      const ids = allIds.slice(i, i + ID_CHUNK);
      const t = await this.readTickets(ids);
      tickets.push(...t.rows);
      truncated = truncated || t.truncated;
      const cats = await pageAll<{ id: string; label: string }>(
        this.logger,
        'load ticket types',
        (from, to) =>
          this.supabase.client
            .from('event_categories')
            .select('id, label')
            .in('event_id', ids)
            .order('id', { ascending: true })
            .range(from, to),
      );
      for (const c of cats.rows) labels[c.id] = c.label;
    }
    for (let i = 0; i < scopeIds.length; i += ID_CHUNK) {
      const o = await this.readOrders(scopeIds.slice(i, i + ID_CHUNK));
      orders.push(...o.rows);
      truncated = truncated || o.truncated;
      sourceReady = sourceReady && o.sourceReady;
    }

    const links = await this.links(organizerId);
    const stateByTicket = await this.states(scopeIds);
    const clicks = await this.clickTracking.read(
      scopeIds,
      query.from,
      query.to,
    );
    const scope = events.filter((e) => scopeIds.includes(e.id));
    const views = scope.reduce((n, e) => n + (e.view_count ?? 0), 0);
    const report = computeInsights({
      tickets,
      orders,
      scopeEventIds: scopeIds,
      labels,
      links,
      from: query.from,
      to: query.to,
      views,
      stateByTicket,
    });
    return {
      ...report,
      clicks,
      states_asked: Object.keys(stateByTicket).length > 0,
      events_in_scope: scopeIds.length,
      source_tracking_ready: sourceReady,
      truncated,
      note: truncated
        ? 'There is a lot of data, so some of it was left out. Narrow it to one event or a shorter period.'
        : null,
    };
  }

  private empty() {
    return computeInsights({
      tickets: [],
      orders: [],
      scopeEventIds: [],
      labels: {},
      links: [],
    });
  }

  private async events(organizerId: string) {
    const run = (cols: string) =>
      this.supabase.client
        .from('events')
        .select(cols)
        .eq('organizer_id', organizerId)
        .order('created_at', { ascending: false })
        .range(0, MAX_EVENTS - 1);
    let res = await run('id, view_count');
    if (res.error && isMissing(res.error)) res = await run('id');
    if (res.error) failWith(this.logger, 'load the events', res.error);
    return (res.data ?? []) as unknown as Array<{
      id: string;
      view_count?: number | null;
    }>;
  }

  private async readTickets(ids: string[]) {
    const run = (cols: string) => (from: number, to: number) =>
      this.supabase.client
        .from('tickets')
        .select(cols)
        .in('event_id', ids)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to);
    try {
      return await pageAll<InsightTicket>(
        this.logger,
        'load registrations',
        run(
          'id, order_id, event_id, category_id, status, created_at, participant_id, participants(email, city)',
        ),
      );
    } catch (e) {
      if (!isNotSet(e)) throw e;
      // The city column comes from a later update: fall back to what every database has.
      return pageAll<InsightTicket>(
        this.logger,
        'load registrations',
        run(
          'id, order_id, event_id, category_id, status, created_at, participant_id, participants(email)',
        ),
      );
    }
  }

  private async readOrders(ids: string[]) {
    const run =
      (cols: string) =>
      (from: number, to: number): Page =>
        this.supabase.client
          .from('orders')
          .select(cols)
          .in('event_context_id', ids)
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to);
    try {
      const r = await pageAll<InsightOrder>(
        this.logger,
        'load orders',
        run('id, status, total_inr, source_code'),
      );
      return { ...r, sourceReady: true };
    } catch (e) {
      if (!isNotSet(e)) throw e;
      const r = await pageAll<InsightOrder>(
        this.logger,
        'load orders',
        run('id, status, total_inr'),
      );
      return { ...r, sourceReady: false };
    }
  }

  /** The "State" answers people gave at checkout. Empty when the form never asked, or the table is unreachable. */
  private async states(scopeIds: string[]): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    try {
      for (let i = 0; i < scopeIds.length; i += ID_CHUNK) {
        const ids = scopeIds.slice(i, i + ID_CHUNK);
        const r = await pageAll<{
          ticket_id: string;
          value_text: string | null;
        }>(this.logger, 'load state answers', (from, to) =>
          this.supabase.client
            .from('registration_answers')
            .select('ticket_id, value_text')
            .in('event_id', ids)
            .eq('field_key', 'state')
            .order('id', { ascending: true })
            .range(from, to),
        );
        for (const a of r.rows)
          if (a.value_text?.trim()) out[a.ticket_id] = a.value_text;
      }
    } catch (e) {
      if (!isNotSet(e)) throw e;
    }
    return out;
  }

  private async links(organizerId: string): Promise<InsightLink[]> {
    const { data, error } = await this.supabase.client
      .from('organiser_tracking_links')
      .select('code, name, kind')
      .eq('organizer_id', organizerId)
      .range(0, 999);
    if (error) {
      if (isMissing(error)) return [];
      failWith(this.logger, 'load the links', error);
    }
    return data ?? [];
  }
}

/** failWith raises the 503 "not set up" exception for a missing column. */
function isNotSet(e: unknown): boolean {
  return (
    typeof e === 'object' &&
    e !== null &&
    'getStatus' in e &&
    (e as { getStatus: () => number }).getStatus() === 503
  );
}
