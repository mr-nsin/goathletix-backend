import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase.service';
import { assignSchemeBibs, loadScheme } from '../registrations/bib-scheme';
import type {
  AssignBibsDto,
  OverviewQueryDto,
  ParticipantFilter,
  ParticipantSort,
  ParticipantsQueryDto,
  StatsQueryDto,
  UpdateParticipantDto,
} from './dto/ops.dto';
import {
  PAID_STATUSES,
  PENDING_STATUSES,
  summarise,
  summariseStats,
  type InsightTicket,
  type StatsTicket,
} from './organiser-participants.logic';
import { pageAll } from './growth/growth.shared';

const STATS_COLUMNS =
  'status, price_inr, discount_inr, bib_number, created_at, event_categories(label), events!inner(organizer_id)';

export const LIST_COLUMNS =
  'id, event_id, attendee_name, attendee_email, attendee_phone, attendee_gender, attendee_birth_year, bib_number, status, price_inr, discount_inr, checked_in_at, created_at, form_answers, event_categories(label), events!inner(event_name, organizer_id)';
const INSIGHT_COLUMNS =
  'status, price_inr, discount_inr, created_at, attendee_gender, attendee_birth_year, events!inner(organizer_id)';
/** PostgREST returns at most this many rows per request. */
const BATCH = 1000;
const PAGE_SIZE = 25;
const OVERVIEW_TTL_MS = 30_000;
const OVERVIEW_CACHE_MAX = 200;

interface DbError {
  code: string;
  message: string;
}

export interface ListRow {
  id: string;
  event_id: string;
  attendee_name: string;
  attendee_email: string | null;
  attendee_phone: string | null;
  attendee_gender: string | null;
  attendee_birth_year: number | null;
  bib_number: string | null;
  status: string;
  price_inr: number;
  discount_inr: number;
  checked_in_at: string | null;
  created_at: string;
  form_answers: Record<string, unknown> | null;
  event_categories: { label: string } | null;
  events: { event_name: string };
}

interface BibRow {
  id: string;
  bib_number: string | null;
  status: string;
}

const FILTER_STATUSES: Record<ParticipantFilter, string[]> = {
  paid: PAID_STATUSES,
  pending: PENDING_STATUSES,
  checked_in: ['checked_in'],
  cancelled: ['cancelled', 'refunded', 'transferred'],
  no_bib: ['confirmed', 'checked_in'],
};

/** Postgres "function not found" code; the RPC isn't deployed yet. */
const PG_UNDEFINED_FUNCTION = '42883';

export interface AssignBibsResult {
  assigned: number;
  unplaced: { ticketId: string; attendeeName: string; reason: string }[];
}

const SORTS: Record<ParticipantSort, { column: string; ascending: boolean }> = {
  newest: { column: 'created_at', ascending: false },
  oldest: { column: 'created_at', ascending: true },
  name: { column: 'attendee_name', ascending: true },
  amount_high: { column: 'price_inr', ascending: false },
  amount_low: { column: 'price_inr', ascending: true },
};

export const toParticipant = (r: ListRow) => ({
  id: r.id,
  eventId: r.event_id,
  eventName: r.events.event_name,
  category: r.event_categories?.label ?? '',
  name: r.attendee_name,
  email: r.attendee_email,
  phone: r.attendee_phone,
  gender: r.attendee_gender,
  birthYear: r.attendee_birth_year,
  bib: r.bib_number,
  status: r.status,
  amountInr: Math.max(r.price_inr - r.discount_inr, 0),
  checkedInAt: r.checked_in_at,
  createdAt: r.created_at,
  form_answers: r.form_answers ?? {},
});

/**
 * Registrants of one organiser's events. The service key bypasses RLS, so every read is joined to
 * `events` and filtered by `organizer_id`, and a ticket is looked up that way before it is changed.
 */
@Injectable()
export class OrganiserParticipantsService {
  private readonly logger = new Logger(OrganiserParticipantsService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async list(organizerId: string, query: ParticipantsQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? PAGE_SIZE;
    let request = this.supabase.client
      .from('tickets')
      .select(LIST_COLUMNS, { count: 'exact' })
      .eq('events.organizer_id', organizerId);
    if (query.eventId) request = request.eq('event_id', query.eventId);
    if (query.categoryId) request = request.eq('category_id', query.categoryId);
    if (query.gender) request = request.eq('attendee_gender', query.gender);
    if (query.status) {
      request = request.in('status', FILTER_STATUSES[query.status]);
      if (query.status === 'no_bib') request = request.is('bib_number', null);
    }
    // Characters that carry meaning in a PostgREST filter are removed, not escaped.
    const term = (query.q ?? '').replace(/[,()*%"\\]+/g, ' ').trim();
    if (term) {
      request = request.or(
        ['attendee_name', 'attendee_email', 'attendee_phone', 'bib_number']
          .map((column) => `${column}.ilike.*${term}*`)
          .join(','),
      );
    }
    const sort = SORTS[query.sort ?? 'newest'];
    const { data, error, count } = await request
      .order(sort.column, { ascending: sort.ascending })
      .order('id', { ascending: true })
      .range((page - 1) * limit, page * limit - 1);
    if (error) this.fail('list', error);
    const rows: unknown = data ?? [];
    const list = rows as ListRow[];
    // Real registrations keep their answers in registration_answers (the tickets.form_answers column is deprecated).
    const answers = await this.answersFor(list.map((r) => r.id));
    return {
      data: list.map((r) => {
        const p = toParticipant(r);
        const own = answers.get(r.id);
        return own ? { ...p, form_answers: { ...p.form_answers, ...own } } : p;
      }),
      total: count ?? 0,
      page,
      limit,
    };
  }

  /** Answers of these tickets as {question: answer}. A missing table or a failed read leaves the list without answers. */
  private async answersFor(
    ticketIds: string[],
  ): Promise<Map<string, Record<string, string>>> {
    const out = new Map<string, Record<string, string>>();
    if (ticketIds.length === 0) return out;
    const { data, error } = await this.supabase.client
      .from('registration_answers')
      .select('ticket_id, field_label, value_text')
      .in('ticket_id', ticketIds);
    if (error) {
      this.logger.warn(`answers -> ${error.message}`);
      return out;
    }
    const rows: unknown = data ?? [];
    for (const a of rows as {
      ticket_id: string;
      field_label: string;
      value_text: string | null;
    }[]) {
      if (!a.value_text) continue;
      const m = out.get(a.ticket_id) ?? {};
      m[a.field_label] = a.value_text;
      out.set(a.ticket_id, m);
    }
    return out;
  }

  /** Counts and mixes across every entry of the organiser (or one event), not just the visible page. */
  async stats(organizerId: string, query: StatsQueryDto) {
    const { rows } = await pageAll<StatsTicket>(
      this.logger,
      'load participant figures',
      (from, to) => {
        let request = this.supabase.client
          .from('tickets')
          .select(STATS_COLUMNS)
          .eq('events.organizer_id', organizerId);
        if (query.eventId) request = request.eq('event_id', query.eventId);
        return request
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to);
      },
    );
    return summariseStats(rows);
  }

  /** Short-lived answers of overview(), per service instance. Key = organiser + event + days, so tenants never share an entry. */
  private readonly overviewCache = new Map<
    string,
    { at: number; value: Promise<unknown> }
  >();

  /**
   * The overview pages through every ticket and aggregates in Node (F-45), so a refresh storm repeats that work.
   * The answer is kept for OVERVIEW_TTL_MS per organiser/event/days; a failed load is never kept.
   */
  overview(organizerId: string, query: OverviewQueryDto) {
    const key = `${organizerId}|${query.eventId ?? ''}|${query.days ?? 30}`;
    const now = Date.now();
    const hit = this.overviewCache.get(key);
    if (hit && now - hit.at < OVERVIEW_TTL_MS)
      return hit.value as ReturnType<
        OrganiserParticipantsService['loadOverview']
      >;
    if (this.overviewCache.size >= OVERVIEW_CACHE_MAX) {
      for (const [k, v] of this.overviewCache)
        if (now - v.at >= OVERVIEW_TTL_MS) this.overviewCache.delete(k);
      if (this.overviewCache.size >= OVERVIEW_CACHE_MAX)
        this.overviewCache.clear();
    }
    const value = this.loadOverview(organizerId, query);
    this.overviewCache.set(key, { at: now, value });
    value.catch(() => {
      if (this.overviewCache.get(key)?.value === value)
        this.overviewCache.delete(key);
    });
    return value;
  }

  private async loadOverview(organizerId: string, query: OverviewQueryDto) {
    const tickets: InsightTicket[] = [];
    for (let from = 0; ; from += BATCH) {
      let request = this.supabase.client
        .from('tickets')
        .select(INSIGHT_COLUMNS)
        .eq('events.organizer_id', organizerId);
      if (query.eventId) request = request.eq('event_id', query.eventId);
      const { data, error } = await request
        .order('created_at')
        .range(from, from + BATCH - 1);
      if (error) this.fail('overview', error);
      const rows: unknown = data ?? [];
      tickets.push(...(rows as InsightTicket[]));
      if ((rows as InsightTicket[]).length < BATCH) break;
    }

    let payouts = this.supabase.client
      .from('organizer_payouts')
      .select('net_inr')
      .eq('organizer_id', organizerId)
      .eq('status', 'paid');
    if (query.eventId) payouts = payouts.eq('event_id', query.eventId);
    const { data, error } = await payouts;
    if (error) this.fail('payouts', error);
    const paidOutInr = ((data ?? []) as { net_inr: number }[]).reduce(
      (sum, p) => sum + p.net_inr,
      0,
    );

    const summary = summarise(tickets, query.days ?? 30, new Date());
    return { ...summary, totals: { ...summary.totals, paidOutInr } };
  }

  /** One change at a time: set or clear the bib, or check in (or undo it). */
  async update(
    organizerId: string,
    ticketId: string,
    dto: UpdateParticipantDto,
  ): Promise<{ id: string }> {
    const changesBib = dto.bib !== undefined;
    if (changesBib === (dto.checkedIn !== undefined)) {
      throw new BadRequestException('Send either bib or checkedIn');
    }
    const { data, error } = await this.supabase.client
      .from('tickets')
      .select('id, status, events!inner(organizer_id)')
      .eq('id', ticketId)
      .eq('events.organizer_id', organizerId)
      .maybeSingle();
    if (error) this.fail('find', error);
    const found: unknown = data;
    if (!found) throw new NotFoundException('Participant not found');
    const { status } = found as { status: string };

    const required = changesBib
      ? ['reserved', 'confirmed', 'checked_in']
      : [dto.checkedIn ? 'confirmed' : 'checked_in'];
    if (!required.includes(status)) {
      throw new ConflictException(
        changesBib
          ? 'This entry is cancelled'
          : dto.checkedIn
            ? 'Only a paid entry that is not yet checked in can be checked in'
            : 'This entry is not checked in',
      );
    }

    const patch = changesBib
      ? { bib_number: dto.bib }
      : {
          status: dto.checkedIn ? 'checked_in' : 'confirmed',
          checked_in_at: dto.checkedIn ? new Date().toISOString() : null,
        };
    // Matching the status again stops two volunteers from overwriting each other.
    const { error: updateError } = await this.supabase.client
      .from('tickets')
      .update(patch)
      .eq('id', ticketId)
      .eq('status', status);
    if (updateError) this.fail('update', updateError);
    return { id: ticketId };
  }

  /**
   * Numbers paid entries without a bib, oldest first. Calls the public.assign_bibs RPC (atomic in SQL);
   * when that function is not deployed yet (Postgres 42883), falls back to the previous JS behaviour so
   * organisers are not blocked on migration 20261222000002.
   */
  async assignBibs(
    organizerId: string,
    dto: AssignBibsDto,
  ): Promise<AssignBibsResult> {
    const event = await this.supabase.client
      .from('events')
      .select('id')
      .eq('id', dto.eventId)
      .eq('organizer_id', organizerId)
      .maybeSingle();
    if (event.error) this.fail('event', event.error);
    if (!event.data) throw new NotFoundException('Event not found');

    // The saved scheme, if one is on. Without a start number it is required (keeps the "turn it on" error for the user); with one,
    // the scheme still supplies prefix, padding and reserved blocks and only the first number is replaced.
    let scheme = await loadScheme(this.supabase.client, dto.eventId);
    if (dto.start === undefined && !scheme)
      throw new BadRequestException(
        'Turn on a number scheme for this event, or send a start number',
      );
    if (scheme && dto.start !== undefined)
      scheme = { ...scheme, start_number: dto.start };

    const rpc = await this.supabase.client.rpc('assign_bibs', {
      p_event_id: dto.eventId,
      p_start_number: dto.start !== undefined && !scheme ? dto.start : null,
      p_division_id: null,
      // The SQL function ignores the saved scheme whenever a start number is sent, so a custom start is passed inside the scheme.
      p_scheme:
        scheme && dto.start !== undefined
          ? {
              prefix: scheme.prefix,
              pad_digits: scheme.pad_digits,
              start_number: scheme.start_number,
              ranges: scheme.ranges,
            }
          : null,
    });
    if (!rpc.error) {
      const payload = (rpc.data ?? {}) as {
        assigned?: { ticketId: string; bib: string }[];
        unplaced?: { ticketId: string; reason: string }[];
      };
      const assigned = payload.assigned ?? [];
      const unplaced = payload.unplaced ?? [];
      return {
        assigned: assigned.length,
        unplaced: await this.decorateUnplaced(unplaced),
      };
    }

    if (rpc.error.code === PG_UNDEFINED_FUNCTION) {
      this.logRpcMissingOnce();
      return this.assignBibsFallback(dto, scheme);
    }
    this.logger.error(`assign_bibs rpc -> ${rpc.error.message}`);
    throw new InternalServerErrorException('Could not complete that request');
  }

  /** JS path kept so organisers aren't blocked before supabase/pending/20261222000002 is applied. */
  private async assignBibsFallback(
    dto: AssignBibsDto,
    scheme?: Awaited<ReturnType<typeof loadScheme>>,
  ): Promise<AssignBibsResult> {
    if (scheme) {
      try {
        const result = await assignSchemeBibs(
          this.supabase.client,
          this.logger,
          dto.eventId,
          undefined,
          scheme,
        );
        // The old helper only returns counts; we cannot name individual unplaced tickets here.
        return { assigned: result.assigned, unplaced: [] };
      } catch (err) {
        this.logger.error(`assign numbers -> ${String(err)}`);
        throw new InternalServerErrorException(
          'Could not complete that request',
        );
      }
    }

    const { data, error } = await this.supabase.client
      .from('tickets')
      .select('id, bib_number, status')
      .eq('event_id', dto.eventId)
      .order('created_at')
      .range(0, BATCH - 1);
    if (error) this.fail('bibs', error);
    const rows = (data ?? []) as BibRow[];
    const used = new Set(rows.map((r) => r.bib_number));
    const waiting = rows.filter(
      (r) => !r.bib_number && PAID_STATUSES.includes(r.status),
    );

    let assigned = 0;
    let next: number = dto.start ?? 1;
    for (const row of waiting) {
      while (used.has(String(next))) next += 1;
      const { error: updateError } = await this.supabase.client
        .from('tickets')
        .update({ bib_number: String(next) })
        .eq('id', row.id);
      if (updateError) this.fail('bib', updateError);
      used.add(String(next));
      assigned += 1;
      next += 1;
    }
    return { assigned, unplaced: [] };
  }

  private async decorateUnplaced(
    rows: { ticketId: string; reason: string }[],
  ): Promise<AssignBibsResult['unplaced']> {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.ticketId);
    const { data, error } = await this.supabase.client
      .from('tickets')
      .select('id, attendee_name')
      .in('id', ids);
    if (error) {
      this.logger.warn(`unplaced names -> ${error.message}`);
      return rows.map((r) => ({
        ticketId: r.ticketId,
        attendeeName: '',
        reason: r.reason,
      }));
    }
    const names = new Map<string, string>();
    for (const t of (data ?? []) as {
      id: string;
      attendee_name: string | null;
    }[])
      names.set(t.id, t.attendee_name ?? '');
    return rows.map((r) => ({
      ticketId: r.ticketId,
      attendeeName: names.get(r.ticketId) ?? '',
      reason: r.reason,
    }));
  }

  private rpcMissingLogged = false;
  private logRpcMissingOnce() {
    if (this.rpcMissingLogged) return;
    this.rpcMissingLogged = true;
    this.logger.warn(
      'public.assign_bibs RPC is missing: apply supabase/pending/20261222000002_bib_and_kyc.sql. Falling back to JS assignment.',
    );
  }

  private fail(action: string, error: DbError): never {
    if (error.code === '23505') {
      throw new ConflictException('That bib number is already in use');
    }
    this.logger.error(`${action} -> ${error.message}`);
    throw new InternalServerErrorException('Could not complete that request');
  }
}
