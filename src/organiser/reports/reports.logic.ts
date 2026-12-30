/**
 * Pure rules for the organiser's sales report, refunds-due list and full participant export (GA-071 WP7).
 * No database or HTTP in here, so the arithmetic is unit tested.
 *
 * Money: the schema stores whole rupees as integers (`*_inr`, never paise, never floats). Everything here is integer
 * arithmetic. Orders are the money truth: an order carries subtotal, discount, tax and fee, so gross, discount, tax and fee
 * are sums of order rows. By ticket type the order-level discount, tax and fee are shared over the order's tickets with the
 * largest-remainder method, so the rows add up to the totals exactly.
 */

/** Orders whose money has been collected (or collected and later refunded). */
export const COLLECTED_ORDER_STATUSES = [
  'paid',
  'fulfilled',
  'partially_fulfilled',
  'partially_refunded',
  'refunded',
];
export const CONFIRMED_TICKET_STATUSES = ['confirmed', 'checked_in', 'no_show'];
export const PENDING_TICKET_STATUSES = ['reserved'];
export const CANCELLED_TICKET_STATUSES = ['cancelled', 'refunded'];
/** A refund still to be paid back by the organiser. */
export const REFUND_DUE_STATUSES = ['pending', 'failed'];
export const REFUND_SETTLED_STATUSES = ['processed', 'manual'];

export interface OrderRow {
  id: string;
  event_context_id?: string | null;
  status: string;
  subtotal_inr: number;
  discount_inr: number;
  tax_inr: number;
  fee_inr: number;
  total_inr: number;
  paid_at?: string | null;
  placed_at?: string | null;
  created_at?: string | null;
}
export interface SaleTicketRow {
  id: string;
  order_id: string;
  category_id: string | null;
  status: string;
  price_inr: number;
}
export interface CancelRow {
  ticket_id: string;
  order_id: string;
  status: string;
  refund_amount_inr: number;
  refund_status: string;
}

export interface Money {
  gross_inr: number;
  discount_inr: number;
  tax_inr: number;
  fee_inr: number;
  /** What buyers paid: gross - discount + tax + fee. Equals the sum of the orders' total_inr. */
  collected_inr: number;
}
export interface TypeLine extends Money {
  category_id: string | null;
  label: string;
  tickets: number;
  refunds_inr: number;
}
export interface DayLine extends Money {
  day: string;
  orders: number;
}
export interface SalesReport extends Money {
  period: { from: string | null; to: string | null };
  orders: number;
  refunds_due_inr: number;
  refunds_settled_inr: number;
  /** Gross less discount less every refund (due and settled). Tax and platform fee are shown apart, not netted. */
  net_inr: number;
  counts: {
    confirmed: number;
    pending: number;
    cancelled: number;
    other: number;
  };
  pending_orders: number;
  pending_inr: number;
  by_ticket_type: TypeLine[];
  by_day: DayLine[];
  /** False when an order row does not add up (subtotal - discount + shipping + tax + fee != total). Never expected. */
  reconciled: boolean;
}

const ZERO: Money = {
  gross_inr: 0,
  discount_inr: 0,
  tax_inr: 0,
  fee_inr: 0,
  collected_inr: 0,
};
const IST_OFFSET_MS = 5.5 * 3_600_000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Indian calendar date (YYYY-MM-DD) of an ISO timestamp. A bare YYYY-MM-DD is already a calendar date and is kept as is. */
export function istDay(value: string | null | undefined): string | null {
  if (!value) return null;
  if (DAY.test(value)) return value;
  const t = Date.parse(value);
  if (Number.isNaN(t)) return null;
  return new Date(t + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export const isDayString = (v: unknown): v is string =>
  typeof v === 'string' &&
  DAY.test(v) &&
  new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

/**
 * Splits `amount` over `weights` in whole units so the parts add up to `amount` exactly (largest remainder, ties to the
 * earlier index). All-zero weights split evenly. Integers only.
 */
export function allocate(amount: number, weights: number[]): number[] {
  const n = weights.length;
  if (n === 0) return [];
  if (amount <= 0) return weights.map(() => 0);
  const w = weights.map((x) => Math.max(0, Math.trunc(x)));
  let total = w.reduce((a, b) => a + b, 0);
  if (total === 0) {
    w.fill(1);
    total = n;
  }
  const parts = w.map((x) => Math.floor((amount * x) / total));
  const rems = w.map((x, i) => ({ i, r: (amount * x) % total }));
  let left = amount - parts.reduce((a, b) => a + b, 0);
  rems.sort((a, b) => b.r - a.r || a.i - b.i);
  for (let k = 0; left > 0; k = (k + 1) % n, left--) parts[rems[k].i] += 1;
  return parts;
}

const addMoney = (a: Money, b: Money): Money => ({
  gross_inr: a.gross_inr + b.gross_inr,
  discount_inr: a.discount_inr + b.discount_inr,
  tax_inr: a.tax_inr + b.tax_inr,
  fee_inr: a.fee_inr + b.fee_inr,
  collected_inr: a.collected_inr + b.collected_inr,
});

const orderDay = (o: OrderRow) =>
  istDay(o.paid_at ?? o.placed_at ?? o.created_at);

function inPeriod(day: string | null, from?: string, to?: string): boolean {
  if (!from && !to) return true;
  if (!day) return false;
  if (from && day < from) return false;
  if (to && day > to) return false;
  return true;
}

export interface SalesInput {
  orders: OrderRow[];
  tickets: SaleTicketRow[];
  cancellations: CancelRow[];
  /** category id -> label */
  labels: Record<string, string>;
  from?: string;
  to?: string;
}

/** The sales report for one event (or any set of orders). Orders outside the period are ignored whole. */
export function computeSales(input: SalesInput): SalesReport {
  const { from, to } = input;
  const orders = input.orders.filter((o) => inPeriod(orderDay(o), from, to));
  const byOrder = new Map(orders.map((o) => [o.id, o]));
  const ticketsByOrder = new Map<string, SaleTicketRow[]>();
  for (const t of input.tickets) {
    if (!byOrder.has(t.order_id)) continue;
    const list = ticketsByOrder.get(t.order_id) ?? [];
    list.push(t);
    ticketsByOrder.set(t.order_id, list);
  }

  let totals: Money = { ...ZERO };
  let reconciled = true;
  let collectedOrders = 0;
  let pendingOrders = 0;
  let pendingInr = 0;
  const types = new Map<string, TypeLine>();
  const days = new Map<string, DayLine>();
  const ticketLine = new Map<string, string>(); // ticket id -> type key
  const typeKey = (id: string | null) => id ?? 'none';
  const line = (id: string | null): TypeLine => {
    const key = typeKey(id);
    let l = types.get(key);
    if (!l) {
      l = {
        category_id: id,
        label: id ? (input.labels[id] ?? 'Ticket type') : 'Add-ons and upgrades bought later',
        tickets: 0,
        refunds_inr: 0,
        ...ZERO,
      };
      types.set(key, l);
    }
    return l;
  };

  const counts = { confirmed: 0, pending: 0, cancelled: 0, other: 0 };
  for (const o of orders) {
    for (const t of ticketsByOrder.get(o.id) ?? []) {
      if (CONFIRMED_TICKET_STATUSES.includes(t.status)) counts.confirmed++;
      else if (PENDING_TICKET_STATUSES.includes(t.status)) counts.pending++;
      else if (CANCELLED_TICKET_STATUSES.includes(t.status)) counts.cancelled++;
      else counts.other++;
    }
    if (o.status === 'pending_payment') {
      pendingOrders++;
      pendingInr += o.total_inr;
    }
    if (!COLLECTED_ORDER_STATUSES.includes(o.status)) continue;
    collectedOrders++;

    const m: Money = {
      gross_inr: o.subtotal_inr,
      discount_inr: o.discount_inr,
      tax_inr: o.tax_inr,
      fee_inr: o.fee_inr,
      collected_inr: o.total_inr,
    };
    totals = addMoney(totals, m);
    if (o.subtotal_inr - o.discount_inr + o.tax_inr + o.fee_inr !== o.total_inr)
      reconciled = false;

    const day = orderDay(o) ?? 'unknown';
    const d = days.get(day) ?? { day, orders: 0, ...ZERO };
    days.set(day, { ...addMoney(d, m), day, orders: d.orders + 1 });

    // Share the order's money over its tickets by price, so by-type lines add up to the totals.
    const ts = ticketsByOrder.get(o.id) ?? [];
    const ids = ts.length ? ts.map((t) => t.category_id) : [null];
    const w = ts.length ? ts.map((t) => t.price_inr) : [1];
    const gross = allocate(o.subtotal_inr, w);
    const disc = allocate(o.discount_inr, w);
    const tax = allocate(o.tax_inr, w);
    const fee = allocate(o.fee_inr, w);
    ids.forEach((cid, i) => {
      const l = line(cid);
      l.tickets += ts.length ? 1 : 0;
      l.gross_inr += gross[i];
      l.discount_inr += disc[i];
      l.tax_inr += tax[i];
      l.fee_inr += fee[i];
      l.collected_inr += gross[i] - disc[i] + tax[i] + fee[i];
      if (ts[i]) ticketLine.set(ts[i].id, typeKey(cid));
    });
  }

  let due = 0;
  let settled = 0;
  for (const c of input.cancellations) {
    const o = byOrder.get(c.order_id);
    if (!o || !COLLECTED_ORDER_STATUSES.includes(o.status)) continue;
    let amount = 0;
    if (REFUND_DUE_STATUSES.includes(c.refund_status)) {
      amount = c.refund_amount_inr;
      due += amount;
    } else if (REFUND_SETTLED_STATUSES.includes(c.refund_status)) {
      amount = c.refund_amount_inr;
      settled += amount;
    }
    const key = ticketLine.get(c.ticket_id);
    if (key && amount) {
      const l = types.get(key);
      if (l) l.refunds_inr += amount;
    }
  }

  return {
    period: { from: from ?? null, to: to ?? null },
    ...totals,
    orders: collectedOrders,
    refunds_due_inr: due,
    refunds_settled_inr: settled,
    net_inr: totals.gross_inr - totals.discount_inr - due - settled,
    counts,
    pending_orders: pendingOrders,
    pending_inr: pendingInr,
    by_ticket_type: [...types.values()].sort(
      (a, b) =>
        b.gross_inr - a.gross_inr ||
        (a.label < b.label ? -1 : a.label > b.label ? 1 : 0),
    ),
    by_day: [...days.values()].sort((a, b) => (a.day < b.day ? -1 : 1)),
    reconciled,
  };
}

export interface SummaryEvent {
  event_id: string;
  event_name: string | null;
  start_date: string | null;
  report: SalesReport;
}

/** Adds per-event reports into one organiser-wide report (by ticket type is left out: types belong to one event). */
export function mergeReports(
  reports: SalesReport[],
  period: { from?: string; to?: string },
): Omit<SalesReport, 'by_ticket_type'> {
  let totals: Money = { ...ZERO };
  const days = new Map<string, DayLine>();
  const out = {
    orders: 0,
    refunds_due_inr: 0,
    refunds_settled_inr: 0,
    net_inr: 0,
    counts: { confirmed: 0, pending: 0, cancelled: 0, other: 0 },
    pending_orders: 0,
    pending_inr: 0,
    reconciled: true,
  };
  for (const r of reports) {
    totals = addMoney(totals, r);
    out.orders += r.orders;
    out.refunds_due_inr += r.refunds_due_inr;
    out.refunds_settled_inr += r.refunds_settled_inr;
    out.net_inr += r.net_inr;
    out.pending_orders += r.pending_orders;
    out.pending_inr += r.pending_inr;
    out.reconciled = out.reconciled && r.reconciled;
    for (const k of ['confirmed', 'pending', 'cancelled', 'other'] as const)
      out.counts[k] += r.counts[k];
    for (const d of r.by_day) {
      const cur = days.get(d.day) ?? { day: d.day, orders: 0, ...ZERO };
      days.set(d.day, {
        ...addMoney(cur, d),
        day: d.day,
        orders: cur.orders + d.orders,
      });
    }
  }
  return {
    period: { from: period.from ?? null, to: period.to ?? null },
    ...totals,
    ...out,
    by_day: [...days.values()].sort((a, b) => (a.day < b.day ? -1 : 1)),
  };
}

/* ------------------------------------------------------------------------------------------------ */
/* Participant export                                                                                */
/* ------------------------------------------------------------------------------------------------ */

export const EXPORT_STATUS_FILTERS = [
  'confirmed',
  'pending',
  'cancelled',
  'checked_in',
] as const;
export type ExportStatusFilter = (typeof EXPORT_STATUS_FILTERS)[number];
export const EXPORT_PAID_FILTERS = ['paid', 'unpaid'] as const;
/** Most rows one export returns. Above this the API refuses and says how to narrow it (never a silent cut). */
export const MAX_EXPORT_ROWS = 20_000;

export interface ExportFilters {
  ticketTypeId?: string;
  status?: ExportStatusFilter;
  paid?: 'paid' | 'unpaid';
  from?: string;
  to?: string;
}

export interface ExportRow {
  ticket_number: string;
  category_id: string | null;
  status: string;
  bib_number: string | null;
  checked_in_at: string | null;
  created_at: string;
  price_inr: number;
  discount_inr: number;
  team_name: string | null;
  waiver_accepted_at: string | null;
  waiver_version: number | null;
  event_categories: { label: string } | null;
  event_divisions: { name: string } | null;
  participants: {
    full_name: string;
    email: string | null;
    phone: string | null;
    gender: string | null;
    birth_date: string | null;
    city?: string | null;
  } | null;
  orders: {
    order_number: string;
    status: string;
    total_inr: number;
    coupon_code: string | null;
    payment_mode?: string | null;
    source?: string | null;
    buyer_name?: string | null;
    buyer_email?: string | null;
    buyer_phone?: string | null;
  } | null;
}

/** paid | unpaid | free | refunded | cancelled, from the order the ticket belongs to. */
export function paymentStatus(o: ExportRow['orders']): string {
  if (!o) return 'unknown';
  if (o.status === 'pending_payment') return 'unpaid';
  if (o.status === 'cancelled') return 'cancelled';
  if (o.status === 'refunded' || o.status === 'partially_refunded')
    return 'refunded';
  return o.total_inr === 0 ? 'free' : 'paid';
}

export function matchesFilters(row: ExportRow, f: ExportFilters): boolean {
  if (f.ticketTypeId && row.category_id !== f.ticketTypeId) return false;
  if (
    f.status === 'confirmed' &&
    !CONFIRMED_TICKET_STATUSES.includes(row.status)
  )
    return false;
  if (f.status === 'pending' && !PENDING_TICKET_STATUSES.includes(row.status))
    return false;
  if (
    f.status === 'cancelled' &&
    !CANCELLED_TICKET_STATUSES.includes(row.status)
  )
    return false;
  if (f.status === 'checked_in' && row.status !== 'checked_in') return false;
  if (f.paid) {
    const p = paymentStatus(row.orders);
    const isPaid = p === 'paid' || p === 'free';
    if (f.paid === 'paid' && !isPaid) return false;
    if (f.paid === 'unpaid' && isPaid) return false;
  }
  return inPeriod(istDay(row.created_at), f.from, f.to);
}

/**
 * A formula-injection safe CSV cell. A leading = @ tab or CR always gets a single quote in front. A leading + or - gets one too,
 * unless the whole cell is a plain number or phone number (digits, spaces, brackets, dots, dashes), so +91 phone numbers survive.
 */
export function safeCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let s =
    typeof value === 'string' || typeof value === 'number'
      ? String(value)
      : typeof value === 'boolean'
        ? value
          ? 'yes'
          : 'no'
        : JSON.stringify(value);
  if (/^[=@\t\r]/.test(s)) s = `'${s}`;
  else if (/^[+-]/.test(s) && !/^[+-]\(?\d[\d\s().-]*$/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const FIXED_EXPORT_COLUMNS = [
  'ticket_number',
  'order_number',
  'bib',
  'name',
  'email',
  'phone',
  'gender',
  'birth_date',
  'city',
  'ticket_type',
  'division',
  'team',
  'status',
  'payment_status',
  'payment_mode',
  'source',
  'price_inr',
  'discount_inr',
  'order_total_inr',
  'coupon_code',
  'waiver_status',
  'waiver_version',
  'checked_in',
  'checked_in_at',
  'registered_at',
] as const;

export interface AnswerCell {
  ticket_id: string;
  field_key: string;
  field_label: string;
  value_text: string | null;
  value_json: unknown;
}

/** One answer as text: the stored text, else a readable form of the structured value. */
export function answerText(a: AnswerCell): string {
  if (
    a.value_text !== null &&
    a.value_text !== undefined &&
    a.value_text !== ''
  )
    return a.value_text;
  const v = a.value_json;
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.map((x) => String(x)).join('; ');
  if (typeof v === 'object')
    return Object.values(v as Record<string, unknown>)
      .filter((x) => x !== null && x !== '')
      .map((x) => String(x))
      .join(' ');
  return typeof v === 'string' ||
    typeof v === 'number' ||
    typeof v === 'boolean'
    ? String(v)
    : '';
}

/**
 * Builds the CSV: the fixed columns, then one column per registration question (the question's field key, in order of first
 * appearance). `rows` and `answersByTicket` are keyed by ticket id so a row with no answers just has empty cells.
 */
export function buildExportCsv(
  rows: Array<ExportRow & { id: string }>,
  answers: AnswerCell[],
): { csv: string; answerKeys: string[] } {
  const keys: string[] = [];
  const byTicket = new Map<string, Map<string, string>>();
  for (const a of answers) {
    if (!keys.includes(a.field_key)) keys.push(a.field_key);
    const m = byTicket.get(a.ticket_id) ?? new Map<string, string>();
    m.set(a.field_key, answerText(a));
    byTicket.set(a.ticket_id, m);
  }
  const headers = [...FIXED_EXPORT_COLUMNS, ...keys.map((k) => `q_${k}`)];
  const lines = rows.map((r) => {
    const o = r.orders;
    const p = r.participants;
    const fixed: unknown[] = [
      r.ticket_number,
      o?.order_number,
      r.bib_number,
      p?.full_name,
      p?.email,
      p?.phone,
      p?.gender,
      p?.birth_date,
      p?.city,
      r.event_categories?.label,
      r.event_divisions?.name,
      r.team_name,
      r.status,
      paymentStatus(o),
      o?.payment_mode,
      o?.source,
      r.price_inr,
      r.discount_inr,
      o?.total_inr,
      o?.coupon_code,
      r.waiver_accepted_at ? 'accepted' : 'missing',
      r.waiver_version,
      r.checked_in_at ? 'yes' : 'no',
      r.checked_in_at,
      r.created_at,
    ];
    const mine = byTicket.get(r.id);
    return [...fixed, ...keys.map((k) => mine?.get(k) ?? '')];
  });
  const csv = [headers, ...lines]
    .map((r) => r.map(safeCell).join(','))
    .join('\r\n');
  return { csv, answerKeys: keys };
}
