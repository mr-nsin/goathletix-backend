import { Injectable, Logger } from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { assertEvent, failWith, isMissing, pageAll } from './growth.shared';
import type { InsightsQueryDto } from './growth.dto';
import type { TrackTrafficDto } from './traffic.dto';

interface Row {
  via: string;
  source: string;
  ref_code: string;
  views: number;
  visitors: number;
  checkouts: number;
  payment_steps: number;
  bookings: number;
}

const COUNTS = [
  'views',
  'visitors',
  'checkouts',
  'payment_steps',
  'bookings',
] as const;
type Totals = Record<(typeof COUNTS)[number], number>;

function group(rows: Row[], key: (r: Row) => string) {
  const out = new Map<string, Totals>();
  for (const r of rows) {
    const k = key(r);
    const t = out.get(k) ?? {
      views: 0,
      visitors: 0,
      checkouts: 0,
      payment_steps: 0,
      bookings: 0,
    };
    for (const c of COUNTS) t[c] += r[c] ?? 0;
    out.set(k, t);
  }
  return out;
}

export function summariseTraffic(rows: Row[]) {
  const list = (m: Map<string, Totals>) =>
    [...m.entries()]
      .map(([key, t]) => ({ key, ...t }))
      .sort((a, b) => b.views - a.views);
  return {
    totals: group(rows, () => 'all').get('all') ?? {
      views: 0,
      visitors: 0,
      checkouts: 0,
      payment_steps: 0,
      bookings: 0,
    },
    by_source: list(group(rows, (r) => r.source)),
    by_via: list(group(rows, (r) => r.via)),
    by_ref: list(
      group(
        rows.filter((r) => r.ref_code),
        (r) => r.ref_code,
      ),
    ),
  };
}

/** Daily traffic and sign-up funnel totals of the organiser's events. */
@Injectable()
export class TrafficService {
  private readonly logger = new Logger(TrafficService.name);

  constructor(private readonly supabase: SupabaseService) {}

  /** Never throws: counting must not disturb a visitor. */
  async record(dto: TrackTrafficDto): Promise<void> {
    try {
      const { error } = await this.supabase.client.rpc('record_event_traffic', {
        p_event_id: dto.eventId,
        p_via: dto.via,
        p_source: dto.source,
        p_ref: dto.ref ?? null,
        p_kind: dto.kind,
        p_first: dto.first === true,
      });
      if (error) this.logger.warn(`traffic not counted -> ${error.code ?? ''}`);
    } catch {
      this.logger.warn('traffic not counted -> request failed');
    }
  }

  async report(organizerId: string, query: InsightsQueryDto) {
    const ids = query.eventId
      ? [query.eventId]
      : await this.eventIds(organizerId);
    if (query.eventId)
      await assertEvent(this.supabase, this.logger, organizerId, query.eventId);
    const probe = await this.supabase.client
      .from('event_traffic_counts')
      .select('day')
      .limit(1);
    if (probe.error) {
      if (isMissing(probe.error))
        return { ready: false, ...summariseTraffic([]) };
      failWith(this.logger, 'load the traffic', probe.error);
    }
    const rows: Row[] = [];
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100);
      const page = await pageAll<Row>(
        this.logger,
        'load the traffic',
        (from, to) => {
          let q = this.supabase.client
            .from('event_traffic_counts')
            .select(
              'via, source, ref_code, views, visitors, checkouts, payment_steps, bookings',
            )
            .in('event_id', chunk);
          if (query.from) q = q.gte('day', query.from);
          if (query.to) q = q.lte('day', query.to);
          return q
            .order('day', { ascending: true })
            .order('event_id', { ascending: true })
            .range(from, to);
        },
      );
      rows.push(...page.rows);
    }
    return { ready: true, ...summariseTraffic(rows) };
  }

  private async eventIds(organizerId: string) {
    const { data, error } = await this.supabase.client
      .from('events')
      .select('id')
      .eq('organizer_id', organizerId)
      .order('created_at', { ascending: false })
      .range(0, 499);
    if (error) failWith(this.logger, 'load the events', error);
    return ((data ?? []) as { id: string }[]).map((e) => e.id);
  }
}
