/**
 * Pure builders for the organiser's report sections (registrations, ticket types, gender and age, cities, revenue, coupons,
 * sources, check-in, results, waitlist, feedback). Every section is one plain table, so the screen and the CSV export
 * show the same figures. Aggregates only: no names or contacts are in any section here (refunds owed is added by the
 * service). Money is whole rupees as integers.
 */
import {
  CANCELLED_TICKET_STATUSES,
  COLLECTED_ORDER_STATUSES,
  CONFIRMED_TICKET_STATUSES,
  PENDING_TICKET_STATUSES,
  computeSales,
  istDay,
  safeCell,
  type CancelRow,
  type OrderRow,
} from './reports.logic';

export const SECTION_KEYS = [
  'summary',
  'events',
  'registrations',
  'ticket_types',
  'gender_age',
  'cities',
  'revenue',
  'coupons',
  'sources',
  'check_in',
  'results',
  'waitlist',
  'feedback',
  'feedback_tags',
  'refunds',
  'addons',
  'offline',
] as const;
export type SectionKey = (typeof SECTION_KEYS)[number];
export type SectionGroup = 'sales' | 'people' | 'event_day';
export type ColumnType = 'text' | 'int' | 'inr' | 'pct';

export interface Column {
  key: string;
  label: string;
  type: ColumnType;
}
export type Cell = string | number | null;
export interface Section {
  key: SectionKey;
  group: SectionGroup;
  title: string;
  note: string;
  columns: Column[];
  rows: Cell[][];
  /** Column keys to draw as a chart. */
  chart?: { label: string; value: string };
  /** Set when the data cannot exist yet (a feature whose table is not there). */
  unavailable?: string;
}

export interface SectionEvent {
  id: string;
  event_name: string | null;
  start_date: string | null;
}
export interface SectionCategory {
  id: string;
  event_id: string;
  label: string;
  capacity: number | null;
}
export interface SectionTicket {
  id: string;
  order_id: string;
  event_id: string;
  category_id: string | null;
  status: string;
  price_inr: number;
  created_at: string;
  checked_in_at: string | null;
  participants: {
    gender: string | null;
    birth_date: string | null;
    city?: string | null;
  } | null;
}
export interface SectionOrder extends OrderRow {
  coupon_code?: string | null;
  source_code?: string | null;
}
export interface ResultRow {
  event_id: string;
  category: string | null;
  status: string;
  finish_time_ms: number | null;
}
export interface WaitRow {
  ticket_type_id: string;
  status: string;
  requested_at: string;
}
export interface FeedbackRow {
  rating: number;
  tags?: string[] | null;
  created_at: string;
}
export interface SectionsInput {
  /** True when the report is about one event. */
  single: boolean;
  events: SectionEvent[];
  categories: SectionCategory[];
  tickets: SectionTicket[];
  orders: SectionOrder[];
  cancellations: CancelRow[];
  /** tracking link code -> link name */
  links: Record<string, string>;
  /** null: the table (or column) is not there. */
  results: ResultRow[] | null;
  waitlist: WaitRow[] | null;
  feedback: FeedbackRow[] | null;
  sourcesReady: boolean;
  from?: string;
  to?: string;
  /** YYYY-MM-DD, used for ages when an event has no date. */
  today: string;
}

const col = (key: string, label: string, type: ColumnType = 'int'): Column => ({
  key,
  label,
  type,
});
const text = (key: string, label: string) => col(key, label, 'text');
const percent = (part: number, whole: number) =>
  whole ? Math.round((part * 1000) / whole) / 10 : 0;
const bump = <K>(m: Map<K, number>, k: K, by = 1) =>
  m.set(k, (m.get(k) ?? 0) + by);

const GENDER_COLUMNS = [
  ['female', 'Female'],
  ['male', 'Male'],
  ['non_binary', 'Non-binary'],
  ['unknown', 'Not given'],
] as const;
export const AGE_BANDS = [
  'Under 18',
  '18 to 29',
  '30 to 39',
  '40 to 49',
  '50 to 59',
  '60 and over',
  'Not given',
];

/** Completed years between two YYYY-MM-DD strings, without time zones. */
export function ageOn(
  birth: string | null | undefined,
  day: string,
): number | null {
  if (!birth || !/^\d{4}-\d{2}-\d{2}/.test(birth)) return null;
  const [by, bm, bd] = birth.slice(0, 10).split('-').map(Number);
  const [y, m, d] = day.slice(0, 10).split('-').map(Number);
  const age = y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
  return age >= 0 && age <= 120 ? age : null;
}

export function ageBand(age: number | null): string {
  if (age === null) return 'Not given';
  if (age < 18) return 'Under 18';
  if (age < 30) return '18 to 29';
  if (age < 40) return '30 to 39';
  if (age < 50) return '40 to 49';
  if (age < 60) return '50 to 59';
  return '60 and over';
}

const tidy = (v: string | null | undefined) => {
  const s = (v ?? '').trim().replace(/\s+/g, ' ');
  return s
    ? s
        .toLowerCase()
        .replace(
          /(^|[\s-])([a-z])/g,
          (_m: string, a: string, b: string) => a + b.toUpperCase(),
        )
    : '';
};

/** h:mm:ss */
export function raceTime(ms: number): string {
  const s = Math.floor(ms / 1000);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${Math.floor(s / 3600)}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}`;
}

export function buildSections(input: SectionsInput): Section[] {
  const { from, to, single } = input;
  const within = (value: string | null | undefined) => {
    if (!from && !to) return true;
    const day = istDay(value);
    return !!day && (!from || day >= from) && (!to || day <= to);
  };
  const eventById = new Map(input.events.map((e) => [e.id, e]));
  const eventName = (id: string) => eventById.get(id)?.event_name ?? 'Untitled';
  const catById = new Map(input.categories.map((c) => [c.id, c]));
  const typeLabel = (id: string | null, eventId: string) => {
    const label = (id && catById.get(id)?.label) || 'No ticket type';
    return single ? label : `${eventName(eventId)}: ${label}`;
  };

  // A booking is dated by when it was paid (or made), the same rule as the sales totals.
  const orderById = new Map(input.orders.map((o) => [o.id, o]));
  const dateOf = (t: SectionTicket) => {
    const o = orderById.get(t.order_id);
    return o?.paid_at ?? o?.placed_at ?? o?.created_at ?? t.created_at;
  };
  const tickets = input.tickets.filter((t) => within(dateOf(t)));
  const confirmed = tickets.filter((t) =>
    CONFIRMED_TICKET_STATUSES.includes(t.status),
  );
  const orders = input.orders.filter((o) =>
    within(o.paid_at ?? o.placed_at ?? o.created_at),
  );
  const labels = Object.fromEntries(
    input.categories.map((c) => [c.id, c.label]),
  );
  const sales = computeSales({
    orders: input.orders,
    tickets: input.tickets,
    cancellations: input.cancellations,
    labels,
    from,
    to,
  });
  const collected = (o: SectionOrder) =>
    COLLECTED_ORDER_STATUSES.includes(o.status);
  const out: Section[] = [];

  out.push({
    key: 'summary',
    group: 'sales',
    title: 'Money summary',
    note: 'Tax and platform fees are shown apart and are not part of net ticket revenue.',
    columns: [text('item', 'Item'), col('amount', 'Amount', 'inr')],
    rows: sales.orders
      ? [
          ['Collected from buyers', sales.collected_inr],
          ['Gross ticket sales', sales.gross_inr],
          ['Discounts and coupons', sales.discount_inr],
          ['Tax charged', sales.tax_inr],
          ['Platform and booking fees', sales.fee_inr],
          ['Refunds owed', sales.refunds_due_inr],
          ['Refunds recorded as paid', sales.refunds_settled_inr],
          ['Net ticket revenue', sales.net_inr],
          ['Unpaid bookings (not counted above)', sales.pending_inr],
        ]
      : [],
  });

  if (!single) {
    const rows = input.events.map((e) => {
      const mine = confirmed.filter((t) => t.event_id === e.id);
      const money = computeSales({
        orders: input.orders.filter((o) => o.event_context_id === e.id),
        tickets: input.tickets,
        cancellations: input.cancellations,
        labels,
        from,
        to,
      });
      return [
        e.event_name ?? 'Untitled',
        e.start_date ?? '',
        mine.length,
        mine.filter((t) => t.status === 'checked_in' || t.checked_in_at).length,
        money.collected_inr,
        money.refunds_due_inr,
        money.net_inr,
      ] as Cell[];
    });
    out.push({
      key: 'events',
      group: 'sales',
      title: 'By event',
      note: 'Events with no entries and no money are left out.',
      columns: [
        text('event', 'Event'),
        text('date', 'Date'),
        col('entries', 'Confirmed'),
        col('checked_in', 'Checked in'),
        col('collected', 'Collected', 'inr'),
        col('refunds', 'Refunds owed', 'inr'),
        col('net', 'Net', 'inr'),
      ],
      rows: rows.filter((r) => r[2] || r[4]),
      chart: { label: 'event', value: 'entries' },
    });
  }

  // Registrations over time
  const days = new Map<string, [number, number, number]>();
  for (const t of tickets) {
    const day = istDay(dateOf(t));
    if (!day) continue;
    const d = days.get(day) ?? [0, 0, 0];
    if (CONFIRMED_TICKET_STATUSES.includes(t.status)) d[0]++;
    else if (PENDING_TICKET_STATUSES.includes(t.status)) d[1]++;
    else if (CANCELLED_TICKET_STATUSES.includes(t.status)) d[2]++;
    days.set(day, d);
  }
  let running = 0;
  out.push({
    key: 'registrations',
    group: 'sales',
    title: 'Registrations over time',
    note: 'Indian calendar days, by when the booking was paid (or made, if unpaid).',
    columns: [
      text('day', 'Day'),
      col('confirmed', 'Confirmed'),
      col('unpaid', 'Unpaid or held'),
      col('cancelled', 'Cancelled'),
      col('running', 'Confirmed so far'),
    ],
    rows: [...days.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([day, [c, p, x]]) => [day, c, p, x, (running += c)]),
    chart: { label: 'day', value: 'confirmed' },
  });

  // By ticket type
  const moneyByType = new Map(
    sales.by_ticket_type.map((l) => [l.category_id, l]),
  );
  const typeRows = input.categories.map((c) => {
    const mine = tickets.filter((t) => t.category_id === c.id);
    const n = (list: string[]) =>
      mine.filter((t) => list.includes(t.status)).length;
    const money = moneyByType.get(c.id);
    const taken = n(CONFIRMED_TICKET_STATUSES);
    return [
      typeLabel(c.id, c.event_id),
      taken,
      n(PENDING_TICKET_STATUSES),
      n(CANCELLED_TICKET_STATUSES),
      c.capacity,
      c.capacity ? percent(taken, c.capacity) : null,
      money?.gross_inr ?? 0,
      money?.discount_inr ?? 0,
      money?.collected_inr ?? 0,
    ] as Cell[];
  });
  out.push({
    key: 'ticket_types',
    group: 'sales',
    title: 'By ticket type',
    note: 'Fill is confirmed entries against capacity; blank where a type has no limit.',
    columns: [
      text('type', 'Ticket type'),
      col('confirmed', 'Confirmed'),
      col('unpaid', 'Unpaid or held'),
      col('cancelled', 'Cancelled'),
      col('capacity', 'Capacity'),
      col('fill', 'Fill', 'pct'),
      col('gross', 'Gross', 'inr'),
      col('discount', 'Discount', 'inr'),
      col('collected', 'Collected', 'inr'),
    ],
    rows: tickets.length ? typeRows : [],
    chart: { label: 'type', value: 'confirmed' },
  });

  out.push({
    key: 'revenue',
    group: 'sales',
    title: 'Revenue and discounts by day',
    note: 'Paid bookings only.',
    columns: [
      text('day', 'Day'),
      col('bookings', 'Bookings'),
      col('gross', 'Gross', 'inr'),
      col('discount', 'Discount', 'inr'),
      col('tax', 'Tax', 'inr'),
      col('fees', 'Fees', 'inr'),
      col('collected', 'Collected', 'inr'),
    ],
    rows: sales.by_day.map((d) => [
      d.day,
      d.orders,
      d.gross_inr,
      d.discount_inr,
      d.tax_inr,
      d.fee_inr,
      d.collected_inr,
    ]),
    chart: { label: 'day', value: 'collected' },
  });

  // Coupons
  const confirmedByOrder = new Map<string, number>();
  for (const t of confirmed) bump(confirmedByOrder, t.order_id);
  const coupons = new Map<string, [number, number, number, number]>();
  for (const o of orders) {
    const code = o.coupon_code?.trim().toUpperCase();
    if (!code || !collected(o)) continue;
    const c = coupons.get(code) ?? [0, 0, 0, 0];
    c[0]++;
    c[1] += confirmedByOrder.get(o.id) ?? 0;
    c[2] += o.discount_inr;
    c[3] += o.total_inr;
    coupons.set(code, c);
  }
  out.push({
    key: 'coupons',
    group: 'sales',
    title: 'Coupons',
    note: 'Paid bookings that used a code.',
    columns: [
      text('code', 'Code'),
      col('bookings', 'Bookings'),
      col('entries', 'Entries'),
      col('discount', 'Discount given', 'inr'),
      col('collected', 'Collected', 'inr'),
    ],
    rows: [...coupons.entries()]
      .sort((a, b) => b[1][0] - a[1][0])
      .map(([code, v]) => [code, ...v]),
    chart: { label: 'code', value: 'bookings' },
  });

  // Tracking sources
  const sources = new Map<string, [number, number]>();
  const seen = new Set<string>();
  for (const t of confirmed) {
    const o = orderById.get(t.order_id);
    const code = o?.source_code ?? '';
    const key = code
      ? (input.links[code] ?? code)
      : 'Direct (no tracking link)';
    const s = sources.get(key) ?? [0, 0];
    s[0]++;
    if (o && !seen.has(o.id) && collected(o)) {
      seen.add(o.id);
      s[1] += o.total_inr;
    }
    sources.set(key, s);
  }
  out.push({
    key: 'sources',
    group: 'sales',
    title: 'Tracking sources',
    note: 'Which tracking link each confirmed entry booked through.',
    columns: [
      text('source', 'Source'),
      col('entries', 'Entries'),
      col('share', 'Share', 'pct'),
      col('collected', 'Collected', 'inr'),
    ],
    rows: input.sourcesReady
      ? [...sources.entries()]
          .sort((a, b) => b[1][0] - a[1][0])
          .map(([label, [n, money]]) => [
            label,
            n,
            percent(n, confirmed.length),
            money,
          ])
      : [],
    chart: { label: 'source', value: 'entries' },
    ...(input.sourcesReady
      ? {}
      : { unavailable: 'Tracking links are not set up yet.' }),
  });

  // Gender and age
  const grid = new Map<string, Record<string, number>>();
  for (const t of confirmed) {
    const event = eventById.get(t.event_id);
    const band = ageBand(
      ageOn(t.participants?.birth_date, event?.start_date ?? input.today),
    );
    const g = t.participants?.gender;
    const key =
      g === 'female' || g === 'male' || g === 'non_binary' ? g : 'unknown';
    const row = grid.get(band) ?? {};
    row[key] = (row[key] ?? 0) + 1;
    grid.set(band, row);
  }
  out.push({
    key: 'gender_age',
    group: 'people',
    title: 'Gender and age',
    note: 'Confirmed entries. Age is on the event date.',
    columns: [
      text('age', 'Age'),
      ...GENDER_COLUMNS.map(([k, l]) => col(k, l)),
      col('total', 'Total'),
    ],
    rows: AGE_BANDS.filter((b) => grid.has(b)).map((b) => {
      const row = grid.get(b) ?? {};
      const values = GENDER_COLUMNS.map(([k]) => row[k] ?? 0);
      return [b, ...values, values.reduce((a, v) => a + v, 0)];
    }),
    chart: { label: 'age', value: 'total' },
  });

  // Cities
  const cities = new Map<string, number>();
  for (const t of confirmed)
    bump(cities, tidy(t.participants?.city) || 'Not given');
  out.push({
    key: 'cities',
    group: 'people',
    title: 'Cities',
    note: 'Confirmed entries, from the city each participant gave.',
    columns: [
      text('city', 'City'),
      col('entries', 'Entries'),
      col('share', 'Share', 'pct'),
    ],
    rows: [...cities.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([city, n]) => [city, n, percent(n, confirmed.length)]),
    chart: { label: 'city', value: 'entries' },
  });

  // Check-in
  const desk = new Map<string, [number, number]>();
  for (const t of confirmed) {
    const key = typeLabel(t.category_id, t.event_id);
    const d = desk.get(key) ?? [0, 0];
    d[0]++;
    if (t.status === 'checked_in' || t.checked_in_at) d[1]++;
    desk.set(key, d);
  }
  out.push({
    key: 'check_in',
    group: 'event_day',
    title: 'Check-in',
    note: 'Confirmed entries checked in at the desk, by ticket type.',
    columns: [
      text('type', 'Ticket type'),
      col('entries', 'Confirmed'),
      col('checked_in', 'Checked in'),
      col('waiting', 'Not checked in'),
      col('rate', 'Turnout', 'pct'),
    ],
    rows: [...desk.entries()].map(([type, [n, c]]) => [
      type,
      n,
      c,
      n - c,
      percent(c, n),
    ]),
    chart: { label: 'type', value: 'checked_in' },
  });

  // Results
  const results = new Map<string, ResultRow[]>();
  for (const r of input.results ?? []) {
    const label = r.category?.trim() || 'No category';
    const key = single ? label : `${eventName(r.event_id)}: ${label}`;
    results.set(key, [...(results.get(key) ?? []), r]);
  }
  out.push({
    key: 'results',
    group: 'event_day',
    title: 'Results',
    note: 'From the results you uploaded. Not affected by the period.',
    columns: [
      text('category', 'Category'),
      col('rows', 'Entries'),
      col('finished', 'Finished'),
      col('dnf', 'Did not finish'),
      col('dns', 'Did not start'),
      col('dsq', 'Disqualified'),
      text('fastest', 'Fastest time'),
    ],
    rows: [...results.entries()].map(([category, list]) => {
      const n = (s: string) => list.filter((r) => r.status === s).length;
      const times = list
        .filter((r) => r.status === 'finished' && r.finish_time_ms !== null)
        .map((r) => Number(r.finish_time_ms));
      return [
        category,
        list.length,
        n('finished'),
        n('dnf'),
        n('dns'),
        n('dsq'),
        times.length ? raceTime(times.reduce((a, b) => Math.min(a, b))) : '',
      ];
    }),
    chart: { label: 'category', value: 'finished' },
    ...(input.results ? {} : { unavailable: 'Results are not set up yet.' }),
  });

  // Waitlist
  const waits = new Map<string, Record<string, number>>();
  for (const w of (input.waitlist ?? []).filter((x) =>
    within(x.requested_at),
  )) {
    const cat = catById.get(w.ticket_type_id);
    const key = typeLabel(w.ticket_type_id, cat?.event_id ?? '');
    const row = waits.get(key) ?? {};
    row[w.status] = (row[w.status] ?? 0) + 1;
    waits.set(key, row);
  }
  out.push({
    key: 'waitlist',
    group: 'event_day',
    title: 'Waitlist',
    note: 'People who asked for a place in a full ticket type.',
    columns: [
      text('type', 'Ticket type'),
      col('waiting', 'Waiting'),
      col('promoted', 'Offered a place'),
      col('cancelled', 'Cancelled'),
      col('expired', 'Expired'),
    ],
    rows: [...waits.entries()].map(([type, r]) => [
      type,
      r.waiting ?? 0,
      r.promoted ?? 0,
      r.cancelled ?? 0,
      r.expired ?? 0,
    ]),
    chart: { label: 'type', value: 'waiting' },
    ...(input.waitlist
      ? {}
      : { unavailable: 'The waitlist is not set up yet.' }),
  });

  // Feedback
  const feedback = (input.feedback ?? []).filter((f) => within(f.created_at));
  const ratings = new Map<number, number>();
  const tags = new Map<string, number>();
  for (const f of feedback) {
    bump(ratings, f.rating);
    for (const tag of f.tags ?? []) bump(tags, tag.replace(/_/g, ' '));
  }
  const noFeedback = input.feedback
    ? {}
    : { unavailable: 'Booking feedback is not set up yet.' };
  const average = feedback.length
    ? (feedback.reduce((a, f) => a + f.rating, 0) / feedback.length).toFixed(1)
    : null;
  out.push({
    key: 'feedback',
    group: 'event_day',
    title: 'Booking feedback ratings',
    note: average
      ? `Average ${average} out of 10 from ${feedback.length} ${feedback.length === 1 ? 'response' : 'responses'}, left right after booking.`
      : 'Ratings out of 10 left right after booking.',
    columns: [
      text('rating', 'Rating'),
      col('responses', 'Responses'),
      col('share', 'Share', 'pct'),
    ],
    rows: [...ratings.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([r, n]) => [String(r), n, percent(n, feedback.length)]),
    chart: { label: 'rating', value: 'responses' },
    ...noFeedback,
  });
  out.push({
    key: 'feedback_tags',
    group: 'event_day',
    title: 'Booking feedback topics',
    note: 'Topics people picked with their rating. One response can pick several.',
    columns: [text('topic', 'Topic'), col('responses', 'Responses')],
    rows: [...tags.entries()].sort((a, b) => b[1] - a[1]),
    chart: { label: 'topic', value: 'responses' },
    ...noFeedback,
  });

  return out;
}

/** One section as CSV, with the same formula-injection guard as the full participant export. */
export function sectionCsv(section: Section): string {
  return [section.columns.map((c) => c.label), ...section.rows]
    .map((r) => r.map(safeCell).join(','))
    .join('\r\n');
}
