import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { failWith, isMissing, notSetUp, typed } from '../growth/growth.shared';
import type { SaveSeriesDto } from './series.dto';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PUBLIC_EVENT = 'id, event_name, city, start_date, end_date';

interface SeriesRow {
  id: string;
  name: string;
  description: string | null;
}
export interface SeriesEvent {
  id: string;
  event_name: string;
  city: string | null;
  start_date: string;
  end_date: string | null;
}

/** Series of one organiser's events (annual editions, a weekly run). Every query is scoped to the organiser. */
@Injectable()
export class SeriesService {
  private readonly logger = new Logger(SeriesService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async list(organizerId: string) {
    const client = this.supabase.client;
    const series = await client
      .from('event_series')
      .select('id, name, description')
      .eq('organizer_id', organizerId)
      .order('created_at', { ascending: false });
    if (series.error) {
      if (isMissing(series.error)) return { series: [], setup_needed: true };
      failWith(this.logger, 'load the series', series.error);
    }
    const members = await client
      .from('events')
      .select('id, series_id')
      .eq('organizer_id', organizerId)
      .not('series_id', 'is', null)
      .range(0, 999);
    if (members.error) failWith(this.logger, 'load the events', members.error);
    const rows = typed<{ id: string; series_id: string }[]>(members.data ?? []);
    return {
      series: typed<SeriesRow[]>(series.data ?? []).map((s) => ({
        ...s,
        event_ids: rows.filter((r) => r.series_id === s.id).map((r) => r.id),
      })),
      setup_needed: false,
    };
  }

  /** Every id must be an event of this organiser. Returns the sport of the first, which the series takes. */
  private async ownEvents(organizerId: string, ids: string[]): Promise<string> {
    const { data, error } = await this.supabase.client
      .from('events')
      .select('id, sport_type')
      .in('id', ids)
      .eq('organizer_id', organizerId);
    if (error) failWith(this.logger, 'look up the events', error);
    const rows = typed<{ id: string; sport_type: string }[]>(data ?? []);
    if (rows.length !== ids.length)
      throw new NotFoundException('Event not found');
    return rows.find((r) => r.id === ids[0])?.sport_type ?? rows[0].sport_type;
  }

  private async own(organizerId: string, seriesId: string) {
    const { data, error } = await this.supabase.client
      .from('event_series')
      .select('id')
      .eq('id', seriesId)
      .eq('organizer_id', organizerId)
      .maybeSingle();
    if (error) failWith(this.logger, 'look up the series', error);
    if (!data) throw new NotFoundException('Series not found');
  }

  async create(organizerId: string, dto: SaveSeriesDto) {
    const sport = await this.ownEvents(organizerId, dto.eventIds);
    const { data, error } = await this.supabase.client
      .from('event_series')
      .insert({
        organizer_id: organizerId,
        name: dto.name.trim(),
        description: dto.description?.trim() || null,
        sport_type: sport,
      })
      .select('id')
      .single<{ id: string }>();
    if (error) failWith(this.logger, 'save the series', error);
    await this.setMembers(organizerId, data.id, dto.eventIds);
    return { id: data.id };
  }

  async update(organizerId: string, seriesId: string, dto: SaveSeriesDto) {
    await this.own(organizerId, seriesId);
    await this.ownEvents(organizerId, dto.eventIds);
    const { error } = await this.supabase.client
      .from('event_series')
      .update({
        name: dto.name.trim(),
        description: dto.description?.trim() || null,
      })
      .eq('id', seriesId)
      .eq('organizer_id', organizerId);
    if (error) failWith(this.logger, 'save the series', error);
    const cleared = await this.supabase.client
      .from('events')
      .update({ series_id: null })
      .eq('series_id', seriesId)
      .eq('organizer_id', organizerId);
    if (cleared.error) failWith(this.logger, 'save the series', cleared.error);
    await this.setMembers(organizerId, seriesId, dto.eventIds);
    return { id: seriesId };
  }

  private async setMembers(
    organizerId: string,
    seriesId: string,
    ids: string[],
  ) {
    const { error } = await this.supabase.client
      .from('events')
      .update({ series_id: seriesId })
      .in('id', ids)
      .eq('organizer_id', organizerId);
    if (error) failWith(this.logger, 'add the events', error);
  }

  /** The events stay; the database clears their series_id. */
  async remove(organizerId: string, seriesId: string) {
    await this.own(organizerId, seriesId);
    const { error } = await this.supabase.client
      .from('event_series')
      .delete()
      .eq('id', seriesId)
      .eq('organizer_id', organizerId);
    if (error) {
      if (isMissing(error)) throw notSetUp();
      failWith(this.logger, 'remove the series', error);
    }
    return { id: seriesId };
  }

  private publicEvents() {
    return this.supabase.client
      .from('events')
      .select(`${PUBLIC_EVENT}, series_id`)
      .eq('visibility', 'public')
      .eq('publication_status', 'published')
      .is('deleted_at', null);
  }

  /** The series of a public event and its other public events. Anything unknown answers "no series". */
  async forEvent(eventId: string) {
    const none = { series: null, events: [] as SeriesEvent[] };
    if (!UUID_RE.test(eventId)) return none;
    const me = await this.publicEvents()
      .eq('id', eventId)
      .maybeSingle<{ series_id: string | null }>();
    const seriesId = me.data?.series_id;
    if (me.error || !seriesId) return none;
    const [series, events] = await Promise.all([
      this.supabase.client
        .from('event_series')
        .select('name, description')
        .eq('id', seriesId)
        .maybeSingle<{ name: string; description: string | null }>(),
      this.publicEvents()
        .eq('series_id', seriesId)
        .order('start_date', { ascending: true })
        .range(0, 99),
    ]);
    if (series.error || events.error || !series.data) return none;
    return {
      series: series.data,
      events: typed<SeriesEvent[]>(events.data ?? []).filter(
        (e) => e.id !== eventId,
      ),
    };
  }

  /** Every series with a public event, for an organiser's public page. */
  async forOrganiser(slug: string) {
    const none = { series: [] as { name: string; events: SeriesEvent[] }[] };
    if (!/^[a-z0-9][a-z0-9-]{0,99}$/i.test(slug)) return none;
    const org = await this.supabase.client
      .from('organizers')
      .select('id')
      .eq('slug', slug.toLowerCase())
      .maybeSingle<{ id: string }>();
    if (org.error || !org.data) return none;
    const events = await this.publicEvents()
      .eq('organizer_id', org.data.id)
      .not('series_id', 'is', null)
      .order('start_date', { ascending: true })
      .range(0, 199);
    const rows = typed<(SeriesEvent & { series_id: string })[]>(
      events.data ?? [],
    );
    if (events.error || rows.length === 0) return none;
    const series = await this.supabase.client
      .from('event_series')
      .select('id, name')
      .in('id', [...new Set(rows.map((r) => r.series_id))]);
    if (series.error) return none;
    return {
      series: typed<{ id: string; name: string }[]>(series.data ?? []).map(
        (s) => ({
          name: s.name,
          events: rows.filter((r) => r.series_id === s.id),
        }),
      ),
    };
  }
}
