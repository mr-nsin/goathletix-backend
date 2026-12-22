import { Injectable, Logger } from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { ID_CHUNK, isMissing, pageAll } from './growth.shared';
import { summariseClicks, type ClickRow } from './click-tracking.logic';

/**
 * Counts clicks on the public event page and reads the totals back for Insights. A click is stored as a daily counter only:
 * no cookie, no IP, no user id. A missing table or function never raises an error to the visitor.
 */
@Injectable()
export class ClickTrackingService {
  private readonly logger = new Logger(ClickTrackingService.name);

  constructor(private readonly supabase: SupabaseService) {}

  /** Never throws: a failed count must not disturb the page the visitor is on. */
  async record(eventId: string, kind: string): Promise<void> {
    try {
      const { error } = await this.supabase.client.rpc('record_event_click', {
        p_event_id: eventId,
        p_kind: kind,
      });
      // Not set up yet, or an event that does not exist (foreign key): both are quiet.
      if (error && !isMissing(error) && error.code !== '23503')
        this.logger.warn(`click not counted -> ${error.code ?? 'error'}`);
    } catch {
      this.logger.warn('click not counted -> request failed');
    }
  }

  /** A/B counter of a landing page. Never throws, same quiet rules as `record`. */
  async recordExperiment(
    eventId: string,
    variant: string,
    kind: string,
  ): Promise<void> {
    try {
      const { error } = await this.supabase.client.rpc(
        'record_landing_experiment',
        { p_event_id: eventId, p_variant: variant, p_kind: kind },
      );
      if (error && !isMissing(error) && error.code !== '23503')
        this.logger.warn(`experiment not counted -> ${error.code ?? 'error'}`);
    } catch {
      this.logger.warn('experiment not counted -> request failed');
    }
  }

  /** Clicks for the events in scope, or `ready: false` when the table is not there yet. Never invented. */
  async read(
    scopeIds: string[],
    from?: string,
    to?: string,
  ): Promise<ClickReport> {
    const rows: ClickRow[] = [];
    try {
      for (let i = 0; i < scopeIds.length; i += ID_CHUNK) {
        const ids = scopeIds.slice(i, i + ID_CHUNK);
        const r = await pageAll<ClickRow>(
          this.logger,
          'load clicks',
          (a, b) => {
            let q = this.supabase.client
              .from('event_click_counts')
              .select('day, kind, count')
              .in('event_id', ids);
            if (from) q = q.gte('day', from);
            if (to) q = q.lte('day', to);
            return q
              .order('day', { ascending: true })
              .order('event_id', { ascending: true })
              .order('kind', { ascending: true })
              .range(a, b);
          },
        );
        rows.push(...r.rows);
      }
    } catch (e) {
      // failWith raises a 503 "not set up" for a missing table; any other failure is logged and shown as unavailable.
      if (isNotSetUp(e)) return { ready: false, ...summariseClicks([]) };
      this.logger.warn('clicks could not be read');
      return { ready: false, ...summariseClicks([]) };
    }
    return { ready: true, ...summariseClicks(rows) };
  }
}

export type ClickReport = { ready: boolean } & ReturnType<
  typeof summariseClicks
>;

function isNotSetUp(e: unknown): boolean {
  return (
    typeof e === 'object' &&
    e !== null &&
    'getStatus' in e &&
    (e as { getStatus: () => number }).getStatus() === 503
  );
}
