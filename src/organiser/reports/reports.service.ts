import {
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { writeAudit } from '../verification/audit-log';
import {
  CANCELLED_TICKET_STATUSES,
  COLLECTED_ORDER_STATUSES,
  MAX_EXPORT_ROWS,
  REFUND_DUE_STATUSES,
  buildExportCsv,
  computeSales,
  isDayString,
  istDay,
  matchesFilters,
  mergeReports,
  type AnswerCell,
  type CancelRow,
  type ExportFilters,
  type ExportRow,
  type OrderRow,
  type SaleTicketRow,
  type SummaryEvent,
  CONFIRMED_TICKET_STATUSES,
} from './reports.logic';
import {
  buildSections,
  sectionCsv,
  type FeedbackRow,
  type ResultRow,
  type Section,
  type SectionCategory,
  type SectionKey,
  type SectionOrder,
  type SectionTicket,
  type WaitRow,
} from './report-sections.logic';
import type {
  ParticipantExportQueryDto,
  ReportPeriodQueryDto,
} from './reports.dto';

const PAGE = 1000;
/** Pages read per query before the service gives up (200 pages = 200,000 rows). */
const MAX_PAGES = 200;
const MAX_SUMMARY_EVENTS = 500;
const ID_CHUNK = 100;

/** Same day rule as the other sections: an IST day inside the chosen dates, or any day when none are chosen. */
function inPeriod(at: string, period: { from?: string; to?: string }) {
  if (!period.from && !period.to) return true;
  const day = istDay(at);
  return (
    !!day &&
    (!period.from || day >= period.from) &&
    (!period.to || day <= period.to)
  );
}
const ORDER_COLUMNS =
  'id, event_context_id, status, subtotal_inr, discount_inr, tax_inr, fee_inr, total_inr, paid_at, placed_at, created_at';
const MISSING_TABLE = new Set(['42P01', 'PGRST205']);
const MISSING_COLUMN = new Set(['42703', 'PGRST204']);

interface DbError {
  code?: string;
  message: string;
}
// PostgREST infers embedded rows as arrays; the real shape is cast per call site.
type Page = PromiseLike<{ data: unknown; error: DbError | null }>;

export const PAYOUTS_NOTE =
  'Payout runs are not enabled yet: online payments are not live, so nothing has been paid out and no settlement statement exists. Figures below are what the bookings add up to.';

/**
 * Money and participant reports. The service key bypasses RLS, so every method first proves the event belongs to the organiser
 * in the route. Money is whole rupees in integers (see reports.logic.ts).
 */
@Injectable()
export class ReportsService {
  private readonly logger = new Logger(ReportsService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async sales(
    organizerId: string,
    eventId: string,
    query: ReportPeriodQueryDto,
  ) {
    const period = this.period(query);
    const event = await this.assertEvent(organizerId, eventId);
    const data = await this.loadSalesInput([eventId]);
    const report = computeSales({ ...data, ...period });
    return {
      event: { id: event.id, name: event.event_name },
      ...report,
      payouts: { enabled: false, note: PAYOUTS_NOTE },
    };
  }

  async summary(organizerId: string, query: ReportPeriodQueryDto) {
    const period = this.period(query);
    const { data: events, error } = await this.supabase.client
      .from('events')
      .select('id, event_name, start_date')
      .eq('organizer_id', organizerId)
      .order('start_date', { ascending: false })
      .range(0, MAX_SUMMARY_EVENTS - 1);
    if (error) this.fail('events', error);
    const list = (events ?? []) as Array<{
      id: string;
      event_name: string | null;
      start_date: string | null;
    }>;
    const ids = list.map((e) => e.id);
    const all = await this.loadSalesInput(ids);
    const byEvent = new Map<string, OrderRow[]>();
    for (const o of all.orders) {
      if (!o.event_context_id) continue;
      const l = byEvent.get(o.event_context_id) ?? [];
      l.push(o);
      byEvent.set(o.event_context_id, l);
    }
    const events_: SummaryEvent[] = list.map((e) => ({
      event_id: e.id,
      event_name: e.event_name,
      start_date: e.start_date,
      report: computeSales({
        orders: byEvent.get(e.id) ?? [],
        tickets: all.tickets,
        cancellations: all.cancellations,
        labels: all.labels,
        ...period,
      }),
    }));
    const merged = mergeReports(
      events_.map((e) => e.report),
      period,
    );
    return {
      ...merged,
      events: events_
        .map((e) => ({
          event_id: e.event_id,
          event_name: e.event_name,
          start_date: e.start_date,
          orders: e.report.orders,
          gross_inr: e.report.gross_inr,
          discount_inr: e.report.discount_inr,
          tax_inr: e.report.tax_inr,
          fee_inr: e.report.fee_inr,
          collected_inr: e.report.collected_inr,
          refunds_due_inr: e.report.refunds_due_inr,
          net_inr: e.report.net_inr,
          confirmed: e.report.counts.confirmed,
        }))
        .filter((e) => e.orders > 0 || e.confirmed > 0),
      events_total: list.length,
      truncated: list.length >= MAX_SUMMARY_EVENTS,
      payouts: { enabled: false, note: PAYOUTS_NOTE },
    };
  }

  /** Cancelled entries whose money is owed back, with the contact to send it to. No refund is executed from here. */
  async refundsDue(organizerId: string, eventId: string) {
    await this.assertEvent(organizerId, eventId);
    const cancels = await this.optionalRows<
      CancelRow & {
        id: string;
        reason: string | null;
        refund_note: string | null;
        created_at: string;
      }
    >('registration_cancellations', (from, to) =>
      this.supabase.client
        .from('registration_cancellations')
        .select(
          'id, ticket_id, order_id, status, refund_amount_inr, refund_status, reason, refund_note, created_at',
        )
        .eq('event_id', eventId)
        .in('status', ['approved', 'completed'])
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to),
    );
    const byTicket = new Map(cancels.map((c) => [c.ticket_id, c]));

    const tickets = await this.pageAll<TicketContact>((from, to) =>
      this.supabase.client
        .from('tickets')
        .select(
          'id, ticket_number, status, price_inr, order_id, event_categories(label), participants(full_name, email, phone), orders(order_number, status, total_inr, buyer_name, buyer_email, buyer_phone)',
        )
        .eq('event_id', eventId)
        .in('status', [...CANCELLED_TICKET_STATUSES])
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to),
    );

    let dueInr = 0;
    let unknown = 0;
    const rows: Array<Record<string, unknown>> = [];
    for (const t of tickets) {
      const paidOrder =
        !!t.orders && COLLECTED_ORDER_STATUSES.includes(t.orders.status);
      const c = byTicket.get(t.id);
      if (!paidOrder || t.orders?.total_inr === 0) continue;
      let amount: number | null = null;
      let state: string;
      if (c) {
        if (!REFUND_DUE_STATUSES.includes(c.refund_status)) continue; // settled or nothing to give back
        amount = c.refund_amount_inr;
        state = c.refund_status;
        dueInr += amount;
      } else if (t.price_inr > 0) {
        state = 'needs_decision';
        unknown++;
      } else continue;
      rows.push({
        ticket_id: t.id,
        ticket_number: t.ticket_number,
        order_number: t.orders?.order_number ?? null,
        ticket_type: t.event_categories?.label ?? null,
        ticket_price_inr: t.price_inr,
        amount_inr: amount,
        state,
        reason: c?.reason ?? null,
        note: c?.refund_note ?? null,
        cancelled_at: c?.created_at ?? null,
        name: t.participants?.full_name ?? t.orders?.buyer_name ?? null,
        email: t.participants?.email ?? t.orders?.buyer_email ?? null,
        phone: t.participants?.phone ?? t.orders?.buyer_phone ?? null,
      });
    }
    return {
      count: rows.length,
      due_inr: dueInr,
      amount_unknown: unknown,
      rows,
      note: 'Nothing is refunded from this screen. Pay these back yourself, then record it on the registration.',
    };
  }

  /** Full participant export: fixed columns plus every registration question, filtered, capped at MAX_EXPORT_ROWS. */
  async participantsCsv(
    organizerId: string,
    eventId: string,
    userId: string,
    query: ParticipantExportQueryDto,
  ): Promise<string> {
    const period = this.period(query);
    await this.assertEvent(organizerId, eventId);
    const filters: ExportFilters = {
      ticketTypeId: query.ticketTypeId,
      status: query.status,
      paid: query.paid,
      ...period,
    };

    const matched: Array<ExportRow & { id: string }> = [];
    for (let page = 0; ; page++) {
      if (page >= MAX_PAGES) this.tooMany();
      const from = page * PAGE;
      const rows = await this.exportPage(eventId, from);
      for (const r of rows) {
        if (!matchesFilters(r, filters)) continue;
        matched.push(r);
        if (matched.length > MAX_EXPORT_ROWS) this.tooMany();
      }
      if (rows.length < PAGE) break;
    }

    const wanted = new Set(matched.map((r) => r.id));
    const answers = wanted.size
      ? (
          await this.optionalRows<AnswerCell>(
            'registration_answers',
            (from, to) =>
              this.supabase.client
                .from('registration_answers')
                .select(
                  'ticket_id, field_key, field_label, value_text, value_json',
                )
                .eq('event_id', eventId)
                .order('ticket_id', { ascending: true })
                .order('field_key', { ascending: true })
                .range(from, to),
          )
        ).filter((a) => wanted.has(a.ticket_id))
      : [];

    const { csv, answerKeys } = buildExportCsv(matched, answers);
    await writeAudit(this.supabase, {
      organizerId,
      eventId,
      actorUserId: userId,
      action: 'participant.export',
      entityType: 'event',
      entityId: eventId,
      summary: `Exported ${matched.length} participants with answers`,
      changes: {
        rows: matched.length,
        questions: answerKeys.length,
        filters: Object.fromEntries(
          Object.entries(filters).filter(([, v]) => v !== undefined),
        ),
      },
    });
    return csv;
  }

  /**
   * Every report section of one event, or of all the organiser's events (eventId null). Refunds owed (with contacts) is a
   * section of a single event only.
   */
  async sections(
    organizerId: string,
    eventId: string | null,
    query: ReportPeriodQueryDto,
  ) {
    const period = this.period(query);
    if (eventId) await this.assertEvent(organizerId, eventId);
    const q = this.supabase.client
      .from('events')
      .select('id, event_name, start_date')
      .eq('organizer_id', organizerId);
    const { data, error } = await (eventId ? q.eq('id', eventId) : q)
      .order('start_date', { ascending: false })
      .range(0, MAX_SUMMARY_EVENTS - 1);
    if (error) this.fail('events', error);
    const events = (data ?? []) as Array<{
      id: string;
      event_name: string | null;
      start_date: string | null;
    }>;
    const sections = buildSections({
      single: !!eventId,
      events,
      ...(await this.loadSectionData(
        organizerId,
        events.map((e) => e.id),
      )),
      ...period,
      today: istDay(new Date().toISOString()) as string,
    });
    const ids = events.map((e) => e.id);
    sections.push(
      await this.addonsSection(ids, period),
      await this.offlineSection(organizerId, eventId, period),
    );
    if (eventId) sections.push(await this.refundsSection(organizerId, eventId));
    return { sections };
  }

  /** One section as a CSV file. Every export is written to the activity log. */
  async sectionExport(
    organizerId: string,
    eventId: string | null,
    userId: string,
    key: SectionKey,
    query: ReportPeriodQueryDto,
  ): Promise<string> {
    const { sections } = await this.sections(organizerId, eventId, query);
    const section = sections.find((s) => s.key === key);
    if (!section) throw new NotFoundException('That report is not available');
    await writeAudit(this.supabase, {
      organizerId,
      eventId,
      actorUserId: userId,
      action: 'report.export',
      entityType: eventId ? 'event' : 'organizer',
      entityId: eventId ?? organizerId,
      summary: `Exported the ${section.title} report (${section.rows.length} rows)`,
      changes: {
        section: key,
        rows: section.rows.length,
        ...this.period(query),
      },
    });
    return sectionCsv(section);
  }

  /** Add-ons bought by entries that are still on: how many of each, and the money. */
  private async addonsSection(
    eventIds: string[],
    period: { from?: string; to?: string },
  ): Promise<Section> {
    const base: Section = {
      key: 'addons',
      group: 'sales',
      title: 'Add-ons',
      note: 'Add-ons on confirmed and checked-in entries.',
      columns: [
        { key: 'name', label: 'Add-on', type: 'text' },
        { key: 'sold', label: 'Sold', type: 'int' },
        { key: 'amount', label: 'Amount', type: 'inr' },
      ],
      chart: { label: 'name', value: 'sold' },
      rows: [],
    };
    type Line = {
      name_snapshot: string;
      amount_inr: number;
      created_at: string;
      tickets: { event_id: string; status: string } | null;
    };
    const lines: Line[] = [];
    try {
      for (let i = 0; i < eventIds.length; i += ID_CHUNK) {
        const ids = eventIds.slice(i, i + ID_CHUNK);
        lines.push(
          ...(await this.pageAll<Line>((from, to) =>
            this.supabase.client
              .from('ticket_addons')
              .select(
                'name_snapshot, amount_inr, created_at, tickets!inner(event_id, status)',
              )
              .in('tickets.event_id', ids)
              .order('id', { ascending: true })
              .range(from, to),
          )),
        );
      }
    } catch (e) {
      if (!(e instanceof MissingTable)) throw e;
      return { ...base, unavailable: 'Add-ons are not set up yet.' };
    }
    const totals = new Map<string, { sold: number; amount: number }>();
    for (const l of lines) {
      if (!CONFIRMED_TICKET_STATUSES.includes(l.tickets?.status ?? ''))
        continue;
      if (!inPeriod(l.created_at, period)) continue;
      const t = totals.get(l.name_snapshot) ?? { sold: 0, amount: 0 };
      t.sold += 1;
      t.amount += l.amount_inr;
      totals.set(l.name_snapshot, t);
    }
    base.rows = [...totals]
      .sort((a, b) => b[1].sold - a[1].sold)
      .map(([name, t]) => [name, t.sold, t.amount]);
    return base;
  }

  /** Entries marked as paid by hand, by the person who confirmed the money, for matching against cash and bank. */
  private async offlineSection(
    organizerId: string,
    eventId: string | null,
    period: { from?: string; to?: string },
  ): Promise<Section> {
    const base: Section = {
      key: 'offline',
      group: 'sales',
      title: 'Paid to you directly, by who confirmed',
      note: 'Entries marked as paid on the participant record. Match this against your cash and bank.',
      columns: [
        { key: 'who', label: 'Confirmed by', type: 'text' },
        { key: 'entries', label: 'Entries', type: 'int' },
        { key: 'amount', label: 'Amount', type: 'inr' },
        { key: 'last', label: 'Last on', type: 'text' },
      ],
      chart: { label: 'who', value: 'amount' },
      rows: [],
    };
    type Mark = {
      actor_user_id: string;
      created_at: string;
      changes: { amountInr?: number } | null;
    };
    let marks: Mark[];
    try {
      marks = await this.pageAll<Mark>((from, to) => {
        const q = this.supabase.client
          .from('organizer_audit_log')
          .select('actor_user_id, created_at, changes')
          .eq('organizer_id', organizerId)
          .eq('action', 'registration.mark_paid');
        return (eventId ? q.eq('event_id', eventId) : q)
          .order('created_at', { ascending: true })
          .range(from, to);
      });
    } catch (e) {
      if (!(e instanceof MissingTable)) throw e;
      return { ...base, unavailable: 'The activity log is not set up yet.' };
    }
    const totals = new Map<
      string,
      { entries: number; amount: number; last: string }
    >();
    for (const m of marks) {
      if (!inPeriod(m.created_at, period)) continue;
      const t = totals.get(m.actor_user_id) ?? {
        entries: 0,
        amount: 0,
        last: '',
      };
      t.entries += 1;
      t.amount += m.changes?.amountInr ?? 0;
      t.last = istDay(m.created_at) ?? t.last;
      totals.set(m.actor_user_id, t);
    }
    if (totals.size === 0) return base;
    const people = await this.supabase.client
      .from('profiles')
      .select('id, full_name')
      .in('id', [...totals.keys()]);
    const names = new Map(
      ((people.data ?? []) as { id: string; full_name: string | null }[]).map(
        (p) => [p.id, p.full_name?.trim()],
      ),
    );
    base.rows = [...totals]
      .sort((a, b) => b[1].amount - a[1].amount)
      .map(([id, t]) => {
        const name = names.get(id);
        return [
          name && !name.includes('@') ? name : 'Team member',
          t.entries,
          t.amount,
          t.last,
        ];
      });
    return base;
  }

  private async refundsSection(
    organizerId: string,
    eventId: string,
  ): Promise<Section> {
    const due = await this.refundsDue(organizerId, eventId);
    const state: Record<string, string> = {
      pending: 'Refund owed',
      failed: 'Refund failed',
      needs_decision: 'Needs a decision',
    };
    return {
      key: 'refunds',
      group: 'sales',
      title: 'Refunds owed',
      note: 'Cancelled entries still to be paid back, with the contact to pay. Contains personal data.',
      columns: [
        { key: 'ticket', label: 'Entry', type: 'text' },
        { key: 'name', label: 'Name', type: 'text' },
        { key: 'type', label: 'Ticket type', type: 'text' },
        { key: 'amount', label: 'Amount decided', type: 'inr' },
        { key: 'price', label: 'Ticket price', type: 'inr' },
        { key: 'state', label: 'State', type: 'text' },
        { key: 'email', label: 'Email', type: 'text' },
        { key: 'phone', label: 'Phone', type: 'text' },
      ],
      rows: due.rows.map((r) =>
        [
          r.ticket_number,
          r.name,
          r.ticket_type,
          r.amount_inr,
          r.ticket_price_inr,
          state[String(r.state)] ?? r.state,
          r.email,
          r.phone,
        ].map((v) => (v ?? null) as string | number | null),
      ),
    };
  }

  private async loadSectionData(organizerId: string, eventIds: string[]) {
    const categories: SectionCategory[] = [];
    const tickets: SectionTicket[] = [];
    const orders: SectionOrder[] = [];
    const cancellations: CancelRow[] = [];
    let results: ResultRow[] | null = [];
    let waitlist: WaitRow[] | null = [];
    let feedback: FeedbackRow[] | null = [];
    let sourcesReady = true;
    const links: Record<string, string> = {};

    for (let i = 0; i < eventIds.length; i += ID_CHUNK) {
      const ids = eventIds.slice(i, i + ID_CHUNK);
      const read = <T>(table: string, cols: string, column = 'event_id') =>
        this.pageAll<T>((from, to) =>
          this.supabase.client
            .from(table)
            .select(cols)
            .in(column, ids)
            .order('id', { ascending: true })
            .range(from, to),
        );
      // Null: the table comes from an SQL file that has not been run here.
      const optional = async <T>(table: string, cols: string) => {
        try {
          return await read<T>(table, cols);
        } catch (e) {
          if (e instanceof MissingTable) return null;
          throw e;
        }
      };

      categories.push(
        ...(await read<SectionCategory>(
          'event_categories',
          'id, event_id, label, capacity',
        )),
      );
      const ticketCols = (person: string) =>
        `id, order_id, event_id, category_id, status, price_inr, created_at, checked_in_at, participants(${person})`;
      tickets.push(
        ...(await this.withFallback(
          () =>
            read<SectionTicket>(
              'tickets',
              ticketCols('gender, birth_date, city'),
            ),
          () =>
            read<SectionTicket>('tickets', ticketCols('gender, birth_date')),
        )),
      );
      const orderRows = (cols: string) =>
        read<SectionOrder>('orders', cols, 'event_context_id');
      orders.push(
        ...(await this.withFallback(
          () => orderRows(`${ORDER_COLUMNS}, coupon_code, source_code`),
          () => {
            sourcesReady = false;
            return orderRows(`${ORDER_COLUMNS}, coupon_code`);
          },
        )),
      );
      cancellations.push(
        ...(
          (await optional<CancelRow & { id: string }>(
            'registration_cancellations',
            'ticket_id, order_id, status, refund_amount_inr, refund_status',
          )) ?? []
        ).filter((c) => c.status === 'approved' || c.status === 'completed'),
      );
      const r = await optional<ResultRow>(
        'events_results',
        'event_id, category, status, finish_time_ms',
      );
      results = r && results ? results.concat(r) : null;
      const w = await optional<WaitRow>(
        'events_waitlist',
        'ticket_type_id, status, requested_at',
      );
      waitlist = w && waitlist ? waitlist.concat(w) : null;
      const f = await this.withFallback(
        () =>
          optional<FeedbackRow>(
            'booking_feedbacks',
            'rating, tags, created_at',
          ),
        () => optional<FeedbackRow>('booking_feedbacks', 'rating, created_at'),
      );
      feedback = f && feedback ? feedback.concat(f) : null;
    }

    if (eventIds.length) {
      const { data, error } = await this.supabase.client
        .from('organiser_tracking_links')
        .select('code, name')
        .eq('organizer_id', organizerId)
        .range(0, 999);
      if (error && !MISSING_TABLE.has(error.code ?? ''))
        this.fail('links', error);
      for (const l of (data ?? []) as Array<{ code: string; name: string }>)
        links[l.code] = l.name;
    }

    return {
      categories,
      tickets,
      orders,
      cancellations,
      links,
      results,
      waitlist,
      feedback,
      sourcesReady,
    };
  }

  /** Runs `full`; when a column from a later SQL file is missing, runs `basic` instead. */
  private async withFallback<T>(
    full: () => Promise<T>,
    basic: () => Promise<T>,
  ): Promise<T> {
    try {
      return await full();
    } catch (e) {
      if (e instanceof MissingColumn) return basic();
      throw e;
    }
  }

  /* ---------------------------------------------------------------- */

  private async exportPage(eventId: string, from: number) {
    const full =
      'id, ticket_number, category_id, status, bib_number, checked_in_at, created_at, price_inr, discount_inr, team_name, waiver_accepted_at, waiver_version, event_categories(label), event_divisions(name), participants(full_name, email, phone, gender, birth_date, city), orders(order_number, status, total_inr, coupon_code, payment_mode, source)';
    const basic =
      'id, ticket_number, category_id, status, bib_number, checked_in_at, created_at, price_inr, discount_inr, team_name, waiver_accepted_at, waiver_version, event_categories(label), participants(full_name, email, phone, gender, birth_date), orders(order_number, status, total_inr, coupon_code)';
    const run = (cols: string) =>
      this.supabase.client
        .from('tickets')
        .select(cols)
        .eq('event_id', eventId)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, from + PAGE - 1);
    let res = await run(full);
    // A column added by a later migration may not be applied yet: fall back to the columns every database has.
    if (res.error && MISSING_COLUMN.has(res.error.code ?? ''))
      res = await run(basic);
    if (res.error) this.fail('export', res.error);
    return (res.data ?? []) as unknown as Array<ExportRow & { id: string }>;
  }

  private tooMany(): never {
    throw new UnprocessableEntityException(
      `This export has more than ${MAX_EXPORT_ROWS.toLocaleString('en-IN')} rows. Narrow it with a ticket type, status, payment or date filter and download it in parts.`,
    );
  }

  /** Orders, tickets, cancellations and ticket-type labels of the given events (read in pages, ids in chunks). */
  private async loadSalesInput(eventIds: string[]) {
    const orders: OrderRow[] = [];
    const tickets: SaleTicketRow[] = [];
    const cancellations: CancelRow[] = [];
    const labels: Record<string, string> = {};
    for (let i = 0; i < eventIds.length; i += ID_CHUNK) {
      const ids = eventIds.slice(i, i + ID_CHUNK);
      orders.push(
        ...(await this.pageAll<OrderRow>((from, to) =>
          this.supabase.client
            .from('orders')
            .select(ORDER_COLUMNS)
            .in('event_context_id', ids)
            .order('created_at', { ascending: true })
            .order('id', { ascending: true })
            .range(from, to),
        )),
      );
      tickets.push(
        ...(await this.pageAll<SaleTicketRow>((from, to) =>
          this.supabase.client
            .from('tickets')
            .select('id, order_id, category_id, status, price_inr')
            .in('event_id', ids)
            .order('created_at', { ascending: true })
            .order('id', { ascending: true })
            .range(from, to),
        )),
      );
      cancellations.push(
        ...(await this.optionalRows<CancelRow>(
          'registration_cancellations',
          (from, to) =>
            this.supabase.client
              .from('registration_cancellations')
              .select(
                'ticket_id, order_id, status, refund_amount_inr, refund_status',
              )
              .in('event_id', ids)
              .in('status', ['approved', 'completed'])
              .order('created_at', { ascending: true })
              .order('id', { ascending: true })
              .range(from, to),
        )),
      );
      cancellations.push(...(await this.extraRefunds(ids)));
      const cats = await this.pageAll<{ id: string; label: string }>(
        (from, to) =>
          this.supabase.client
            .from('event_categories')
            .select('id, label')
            .in('event_id', ids)
            .order('id', { ascending: true })
            .range(from, to),
      );
      for (const c of cats) labels[c.id] = c.label;
    }
    return { orders, tickets, cancellations, labels };
  }

  /** Money returned on add-ons and upgrades bought later: it has no cancellation row of its own. */
  private async extraRefunds(eventIds: string[]): Promise<CancelRow[]> {
    const rows = await this.optionalRows<{
      order_id: string;
      orders: {
        payments:
          { refunds: { amount_inr: number; status: string }[] | null }[] | null;
      } | null;
    }>('order_extras', (from, to) =>
      this.supabase.client
        .from('order_extras')
        .select('order_id, orders(payments(refunds(amount_inr, status)))')
        .in('event_id', eventIds)
        .eq('status', 'applied')
        .order('order_id', { ascending: true })
        .range(from, to),
    );
    return rows.flatMap((r) => {
      const amount = (r.orders?.payments ?? [])
        .flatMap((p) => p.refunds ?? [])
        .filter((x) => x.status !== 'failed')
        .reduce((n, x) => n + x.amount_inr, 0);
      return amount
        ? [
            {
              ticket_id: '',
              order_id: r.order_id,
              status: 'completed',
              refund_amount_inr: amount,
              refund_status: 'processed',
            },
          ]
        : [];
    });
  }

  private period(q: ReportPeriodQueryDto): { from?: string; to?: string } {
    const out: { from?: string; to?: string } = {};
    if (q.from !== undefined) {
      if (!isDayString(q.from))
        throw new UnprocessableEntityException('from is not a real date');
      out.from = q.from;
    }
    if (q.to !== undefined) {
      if (!isDayString(q.to))
        throw new UnprocessableEntityException('to is not a real date');
      out.to = q.to;
    }
    if (out.from && out.to && out.from > out.to)
      throw new UnprocessableEntityException('from is after to');
    return out;
  }

  private async assertEvent(organizerId: string, eventId: string) {
    const { data, error } = await this.supabase.client
      .from('events')
      .select('id, event_name')
      .eq('id', eventId)
      .eq('organizer_id', organizerId)
      .maybeSingle<{ id: string; event_name: string | null }>();
    if (error) this.fail('event lookup', error);
    if (!data) throw new NotFoundException('Event not found');
    return data;
  }

  /** Reads every page of a query; refuses (clear message) rather than silently returning a partial set. */
  private async pageAll<T>(build: (from: number, to: number) => Page) {
    const out: T[] = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const from = page * PAGE;
      const { data, error } = await build(from, from + PAGE - 1);
      if (error) this.fail('report', error);
      const rows = (data ?? []) as T[];
      out.push(...rows);
      if (rows.length < PAGE) return out;
    }
    throw new UnprocessableEntityException(
      'There is too much data for one report. Narrow it with a period.',
    );
  }

  /** Like pageAll, but a table that does not exist yet (migration not applied) reads as empty. */
  private async optionalRows<T>(
    table: string,
    build: (from: number, to: number) => Page,
  ): Promise<T[]> {
    try {
      return await this.pageAll<T>(build);
    } catch (e) {
      if (e instanceof MissingTable) {
        this.logger.warn(`${table} not available: reports continue without it`);
        return [];
      }
      throw e;
    }
  }

  private fail(what: string, error: DbError): never {
    if (MISSING_TABLE.has(error.code ?? '')) throw new MissingTable();
    if (MISSING_COLUMN.has(error.code ?? '')) throw new MissingColumn();
    this.logger.error(`${what} -> ${error.code ?? 'error'} ${error.message}`);
    throw new InternalServerErrorException('Could not build the report');
  }
}

class MissingTable extends InternalServerErrorException {
  constructor() {
    super('Table not available');
  }
}

class MissingColumn extends InternalServerErrorException {
  constructor() {
    super('Column not available');
  }
}

interface TicketContact {
  id: string;
  ticket_number: string;
  status: string;
  price_inr: number;
  order_id: string;
  event_categories: { label: string } | null;
  participants: {
    full_name: string;
    email: string | null;
    phone: string | null;
  } | null;
  orders: {
    order_number: string;
    status: string;
    total_inr: number;
    buyer_name: string | null;
    buyer_email: string | null;
    buyer_phone: string | null;
  } | null;
}
