import { UnprocessableEntityException } from '@nestjs/common';
import type { SupabaseService } from '../../supabase.service';
import {
  allocate,
  buildExportCsv,
  computeSales,
  istDay,
  matchesFilters,
  mergeReports,
  paymentStatus,
  safeCell,
  type CancelRow,
  type ExportRow,
  type OrderRow,
  type SaleTicketRow,
} from './reports.logic';
import {
  ageBand,
  ageOn,
  buildSections,
  sectionCsv,
  type SectionsInput,
} from './report-sections.logic';
import { ReportsService } from './reports.service';

const A = 'cat-a';
const B = 'cat-b';
const order = (o: Partial<OrderRow> & { id: string }): OrderRow => ({
  status: 'paid',
  subtotal_inr: 0,
  discount_inr: 0,
  tax_inr: 0,
  fee_inr: 0,
  total_inr: 0,
  paid_at: '2026-12-10T10:00:00+00:00',
  ...o,
});
const ticket = (
  id: string,
  order_id: string,
  category_id: string,
  price_inr: number,
  status = 'confirmed',
): SaleTicketRow => ({ id, order_id, category_id, price_inr, status });

const ORDERS: OrderRow[] = [
  // 2 tickets: 500 + 300, coupon 100, tax 40, fee 15 -> total 755
  order({
    id: 'o1',
    subtotal_inr: 800,
    discount_inr: 100,
    tax_inr: 40,
    fee_inr: 15,
    total_inr: 755,
  }),
  // 1 ticket 500, tax 25 -> 525 (paid 11 Dec 23:30 UTC = 12 Dec 05:00 IST)
  order({
    id: 'o2',
    subtotal_inr: 500,
    tax_inr: 25,
    total_inr: 525,
    paid_at: '2026-12-11T23:30:00+00:00',
  }),
  // unpaid
  order({
    id: 'o3',
    status: 'pending_payment',
    subtotal_inr: 500,
    total_inr: 500,
    paid_at: null,
    placed_at: '2026-12-11T10:00:00+00:00',
  }),
  // free
  order({ id: 'o4', subtotal_inr: 0, total_inr: 0 }),
];
const TICKETS: SaleTicketRow[] = [
  ticket('t1', 'o1', A, 500),
  ticket('t2', 'o1', B, 300),
  ticket('t3', 'o2', A, 500, 'cancelled'),
  ticket('t4', 'o3', A, 500, 'reserved'),
  ticket('t5', 'o4', B, 0),
];
const CANCELS: CancelRow[] = [
  {
    ticket_id: 't3',
    order_id: 'o2',
    status: 'completed',
    refund_amount_inr: 500,
    refund_status: 'pending',
  },
];
const LABELS = { [A]: '10K', [B]: '5K' };
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe('allocate', () => {
  it('always adds up to the amount, whatever the weights', () => {
    for (const [amount, w] of [
      [100, [1, 1, 1]],
      [7, [500, 300]],
      [1, [0, 0, 0]],
      [999, [3, 0, 5, 11]],
      [0, [4, 4]],
    ] as Array<[number, number[]]>) {
      expect(sum(allocate(amount, w))).toBe(amount);
    }
  });
  it('gives the extra rupee to the larger share', () => {
    expect(allocate(10, [1, 2])).toEqual([3, 7]);
  });
  it('is empty for no weights', () => {
    expect(allocate(5, [])).toEqual([]);
  });
});

describe('istDay', () => {
  it('moves a late UTC time to the next Indian day and keeps a plain date', () => {
    expect(istDay('2026-12-11T23:30:00+00:00')).toBe('2026-12-12');
    expect(istDay('2026-12-11')).toBe('2026-12-11');
    expect(istDay('nonsense')).toBeNull();
  });
});

describe('computeSales reconciliation', () => {
  const r = computeSales({
    orders: ORDERS,
    tickets: TICKETS,
    cancellations: CANCELS,
    labels: LABELS,
  });

  it('totals equal the sum of the order rows', () => {
    const paid = ORDERS.filter((o) => o.status === 'paid');
    expect(r.gross_inr).toBe(sum(paid.map((o) => o.subtotal_inr)));
    expect(r.discount_inr).toBe(sum(paid.map((o) => o.discount_inr)));
    expect(r.tax_inr).toBe(sum(paid.map((o) => o.tax_inr)));
    expect(r.fee_inr).toBe(sum(paid.map((o) => o.fee_inr)));
    expect(r.collected_inr).toBe(sum(paid.map((o) => o.total_inr)));
    expect(r.collected_inr).toBe(1280);
    expect(r.reconciled).toBe(true);
    expect(r.orders).toBe(3);
  });

  it('ticket type lines and day lines add up to the totals', () => {
    for (const k of [
      'gross_inr',
      'discount_inr',
      'tax_inr',
      'fee_inr',
      'collected_inr',
    ] as const) {
      expect(sum(r.by_ticket_type.map((l) => l[k]))).toBe(r[k]);
      expect(sum(r.by_day.map((l) => l[k]))).toBe(r[k]);
    }
  });

  it('puts the late UTC payment on the Indian day', () => {
    expect(r.by_day.map((d) => d.day)).toEqual(['2026-12-10', '2026-12-12']);
  });

  it('counts tickets by state and reports unpaid money apart', () => {
    expect(r.counts).toEqual({
      confirmed: 3,
      pending: 1,
      cancelled: 1,
      other: 0,
    });
    expect(r.pending_orders).toBe(1);
    expect(r.pending_inr).toBe(500);
  });

  it('refunds due reduce the net but not the gross', () => {
    expect(r.refunds_due_inr).toBe(500);
    expect(r.refunds_settled_inr).toBe(0);
    expect(r.net_inr).toBe(1300 - 100 - 500);
    expect(r.by_ticket_type.find((l) => l.label === '10K')?.refunds_inr).toBe(
      500,
    );
  });

  it('filters by period on whole orders', () => {
    const p = computeSales({
      orders: ORDERS,
      tickets: TICKETS,
      cancellations: CANCELS,
      labels: LABELS,
      from: '2026-12-11',
      to: '2026-12-12',
    });
    expect(p.orders).toBe(1);
    expect(p.collected_inr).toBe(525);
    expect(p.refunds_due_inr).toBe(500);
  });

  it('flags an order that does not add up', () => {
    const bad = computeSales({
      orders: [order({ id: 'x', subtotal_inr: 100, total_inr: 90 })],
      tickets: [],
      cancellations: [],
      labels: {},
    });
    expect(bad.reconciled).toBe(false);
  });

  it('is all zero and reconciled with no data', () => {
    const e = computeSales({
      orders: [],
      tickets: [],
      cancellations: [],
      labels: {},
    });
    expect(e.collected_inr).toBe(0);
    expect(e.by_ticket_type).toEqual([]);
    expect(e.by_day).toEqual([]);
    expect(e.reconciled).toBe(true);
  });

  it('merges events into one organiser total', () => {
    const m = mergeReports([r, r], {});
    expect(m.collected_inr).toBe(2560);
    expect(m.counts.confirmed).toBe(6);
    expect(m.by_day.find((d) => d.day === '2026-12-10')?.orders).toBe(4);
  });
});

describe('export filters and CSV', () => {
  const row = (
    over: Partial<ExportRow> & { id: string },
  ): ExportRow & { id: string } => ({
    ticket_number: 'GA-1-1',
    category_id: A,
    status: 'confirmed',
    bib_number: null,
    checked_in_at: null,
    created_at: '2026-12-10T10:00:00+00:00',
    price_inr: 500,
    discount_inr: 0,
    team_name: null,
    waiver_accepted_at: '2026-12-10T10:00:00+00:00',
    waiver_version: 2,
    event_categories: { label: '10K' },
    event_divisions: null,
    participants: {
      full_name: 'Asha Rao',
      email: 'a@x.in',
      phone: '+91 98765 43210',
      gender: 'female',
      birth_date: '1990-01-01',
    },
    orders: {
      order_number: 'GA-1',
      status: 'paid',
      total_inr: 500,
      coupon_code: 'EARLY',
    },
    ...over,
  });

  it('classifies payment from the order', () => {
    expect(
      paymentStatus({
        order_number: 'x',
        status: 'pending_payment',
        total_inr: 5,
        coupon_code: null,
      }),
    ).toBe('unpaid');
    expect(
      paymentStatus({
        order_number: 'x',
        status: 'paid',
        total_inr: 0,
        coupon_code: null,
      }),
    ).toBe('free');
    expect(paymentStatus(null)).toBe('unknown');
  });

  it('filters by ticket type, status, payment and date', () => {
    const paid = row({ id: '1' });
    const unpaid = row({
      id: '2',
      status: 'reserved',
      category_id: B,
      orders: {
        order_number: 'GA-2',
        status: 'pending_payment',
        total_inr: 500,
        coupon_code: null,
      },
    });
    expect(matchesFilters(paid, { ticketTypeId: A })).toBe(true);
    expect(matchesFilters(unpaid, { ticketTypeId: A })).toBe(false);
    expect(matchesFilters(unpaid, { status: 'pending' })).toBe(true);
    expect(matchesFilters(paid, { status: 'pending' })).toBe(false);
    expect(matchesFilters(paid, { paid: 'paid' })).toBe(true);
    expect(matchesFilters(unpaid, { paid: 'paid' })).toBe(false);
    expect(matchesFilters(unpaid, { paid: 'unpaid' })).toBe(true);
    expect(matchesFilters(paid, { from: '2026-12-11' })).toBe(false);
    expect(matchesFilters(paid, { from: '2026-12-10', to: '2026-12-10' })).toBe(
      true,
    );
  });

  it('writes one column per registration question and keeps every answer', () => {
    const { csv, answerKeys } = buildExportCsv(
      [row({ id: 't1' }), row({ id: 't2', ticket_number: 'GA-1-2' })],
      [
        {
          ticket_id: 't1',
          field_key: 'tshirt_size',
          field_label: 'T-shirt',
          value_text: 'M',
          value_json: null,
        },
        {
          ticket_id: 't1',
          field_key: 'emergency_contact',
          field_label: 'Emergency',
          value_text: null,
          value_json: { name: 'Ravi', phone: '9999999999' },
        },
        {
          ticket_id: 't2',
          field_key: 'club',
          field_label: 'Club',
          value_text: 'Pune Runners',
          value_json: null,
        },
      ],
    );
    expect(answerKeys).toEqual(['tshirt_size', 'emergency_contact', 'club']);
    const [head, a, b] = csv.split('\r\n');
    expect(head.endsWith('q_tshirt_size,q_emergency_contact,q_club')).toBe(
      true,
    );
    expect(a).toContain('accepted');
    expect(a).toContain('EARLY');
    expect(a.endsWith(',M,Ravi 9999999999,')).toBe(true);
    expect(b.endsWith(',,,Pune Runners')).toBe(true);
  });

  it('neutralises formulas but keeps phone numbers', () => {
    expect(safeCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(safeCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(safeCell('+cmd|calc')).toBe("'+cmd|calc");
    expect(safeCell('-2+3')).toBe("'-2+3");
    expect(safeCell('+91 98765 43210')).toBe('+91 98765 43210');
    expect(safeCell('a,b')).toBe('"a,b"');
    expect(safeCell('line\nbreak')).toBe('"line\nbreak"');
    expect(safeCell(null)).toBe('');
    expect(safeCell(0)).toBe('0');
  });

  it('exports just the header for no rows', () => {
    const { csv } = buildExportCsv([], []);
    expect(csv.split('\r\n')).toHaveLength(1);
    expect(csv.startsWith('ticket_number,order_number,bib')).toBe(true);
  });
});

/* ----------------------------- service ----------------------------- */
type Res = { data: unknown; error: unknown };
function mock(tables: Record<string, Res>) {
  const from = (table: string) => {
    const res = tables[table] ?? { data: [], error: null };
    const b: Record<string, unknown> = {
      then: (done: (r: Res) => unknown) => Promise.resolve(res).then(done),
    };
    for (const m of [
      'select',
      'insert',
      'eq',
      'in',
      'order',
      'range',
      'maybeSingle',
    ])
      b[m] = () => b;
    return b;
  };
  return { client: { from } } as unknown as SupabaseService;
}
const EV = { id: 'ev', event_name: 'Pune 10K' };

describe('ReportsService', () => {
  const base = (over: Record<string, Res> = {}) =>
    new ReportsService(
      mock({
        events: { data: EV, error: null },
        orders: { data: ORDERS, error: null },
        tickets: { data: TICKETS, error: null },
        registration_cancellations: { data: CANCELS, error: null },
        event_categories: {
          data: [
            { id: A, label: '10K' },
            { id: B, label: '5K' },
          ],
          error: null,
        },
        ...over,
      }),
    );

  it('returns the sales report with an honest payout note', async () => {
    const r = await base().sales('org', 'ev', {});
    expect(r.event.name).toBe('Pune 10K');
    expect(r.collected_inr).toBe(1280);
    expect(r.payouts.enabled).toBe(false);
  });

  it('rejects an event of another organiser', async () => {
    await expect(
      base({ events: { data: null, error: null } }).sales('org', 'ev', {}),
    ).rejects.toThrow('Event not found');
  });

  it('rejects a bad or reversed period', async () => {
    await expect(
      base().sales('org', 'ev', { from: '2026-02-31' }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    await expect(
      base().sales('org', 'ev', { from: '2026-12-12', to: '2026-12-01' }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('still reports when the cancellations table is not applied yet', async () => {
    const r = await base({
      registration_cancellations: {
        data: null,
        error: { code: '42P01', message: 'no table' },
      },
    }).sales('org', 'ev', {});
    expect(r.refunds_due_inr).toBe(0);
    expect(r.collected_inr).toBe(1280);
  });

  it('refunds-due lists the cancelled paid ticket with amount and contact', async () => {
    const svc = base({
      tickets: {
        data: [
          {
            id: 't3',
            ticket_number: 'GA-2-1',
            status: 'cancelled',
            price_inr: 500,
            order_id: 'o2',
            event_categories: { label: '10K' },
            participants: {
              full_name: 'Asha Rao',
              email: 'a@x.in',
              phone: '9876543210',
            },
            orders: {
              order_number: 'GA-2',
              status: 'paid',
              total_inr: 525,
              buyer_name: 'Asha',
              buyer_email: 'a@x.in',
              buyer_phone: null,
            },
          },
          {
            id: 't9',
            ticket_number: 'GA-9-1',
            status: 'cancelled',
            price_inr: 400,
            order_id: 'o9',
            event_categories: { label: '5K' },
            participants: null,
            orders: {
              order_number: 'GA-9',
              status: 'paid',
              total_inr: 400,
              buyer_name: 'Ben',
              buyer_email: 'b@x.in',
              buyer_phone: '9000000000',
            },
          },
          {
            id: 't8',
            ticket_number: 'GA-8-1',
            status: 'cancelled',
            price_inr: 400,
            order_id: 'o8',
            event_categories: null,
            participants: null,
            orders: {
              order_number: 'GA-8',
              status: 'pending_payment',
              total_inr: 400,
              buyer_name: 'C',
              buyer_email: null,
              buyer_phone: null,
            },
          },
        ],
        error: null,
      },
    });
    const r = await svc.refundsDue('org', 'ev');
    expect(r.count).toBe(2);
    expect(r.due_inr).toBe(500);
    expect(r.amount_unknown).toBe(1);
    expect(r.rows[0]).toMatchObject({
      ticket_number: 'GA-2-1',
      amount_inr: 500,
      email: 'a@x.in',
      state: 'pending',
    });
    expect(r.rows[1]).toMatchObject({
      ticket_number: 'GA-9-1',
      amount_inr: null,
      state: 'needs_decision',
      phone: '9000000000',
    });
  });

  it('refunds-due is empty when nothing is owed', async () => {
    const r = await base({ tickets: { data: [], error: null } }).refundsDue(
      'org',
      'ev',
    );
    expect(r).toMatchObject({ count: 0, due_inr: 0, rows: [] });
  });

  it('summary adds events and lists only events with activity', async () => {
    const svc = base({
      events: {
        data: [
          { id: 'ev', event_name: 'Pune 10K', start_date: '2026-12-20' },
          { id: 'ev2', event_name: 'Quiet', start_date: '2026-12-21' },
        ],
        error: null,
      },
      orders: {
        data: ORDERS.map((o) => ({ ...o, event_context_id: 'ev' })),
        error: null,
      },
    });
    const r = await svc.summary('org', {});
    expect(r.collected_inr).toBe(1280);
    expect(r.events).toHaveLength(1);
    expect(r.events[0].event_id).toBe('ev');
    expect(r.events_total).toBe(2);
  });

  it('exports with answers and refuses an oversized export with a clear message', async () => {
    const mk = (id: string) => ({
      id,
      ticket_number: id,
      category_id: A,
      status: 'confirmed',
      bib_number: null,
      checked_in_at: null,
      created_at: '2026-12-10T10:00:00+00:00',
      price_inr: 1,
      discount_inr: 0,
      team_name: null,
      waiver_accepted_at: null,
      waiver_version: null,
      event_categories: { label: '10K' },
      event_divisions: null,
      participants: {
        full_name: '=BAD',
        email: null,
        phone: null,
        gender: null,
        birth_date: null,
      },
      orders: {
        order_number: 'GA-1',
        status: 'paid',
        total_inr: 1,
        coupon_code: null,
      },
    });
    const svc = base({
      tickets: { data: [mk('t1')], error: null },
      registration_answers: {
        data: [
          {
            ticket_id: 't1',
            field_key: 'club',
            field_label: 'Club',
            value_text: 'X',
            value_json: null,
          },
        ],
        error: null,
      },
      organizer_audit_log: { data: null, error: null },
    });
    const csv = await svc.participantsCsv('org', 'ev', 'u1', {});
    expect(csv).toContain("'=BAD");
    expect(csv.split('\r\n')[0]).toContain('q_club');

    const big = base({
      tickets: {
        data: Array.from({ length: 1000 }, (_, i) => mk(`t${i}`)),
        error: null,
      },
    });
    await expect(big.participantsCsv('org', 'ev', 'u1', {})).rejects.toThrow(
      /more than 20,000 rows/,
    );
  });
});

describe('report sections', () => {
  const input: SectionsInput = {
    single: true,
    events: [{ id: 'ev', event_name: 'Pune 10K', start_date: '2027-01-10' }],
    categories: [
      { id: A, event_id: 'ev', label: '10K', capacity: 10 },
      { id: B, event_id: 'ev', label: '5K', capacity: null },
    ],
    tickets: TICKETS.map((t) => ({
      ...t,
      event_id: 'ev',
      created_at: '2026-12-10T10:00:00+00:00',
      checked_in_at: t.id === 't1' ? '2027-01-10T01:00:00+00:00' : null,
      participants: {
        gender: 'female',
        birth_date: '1990-01-11',
        city: '=cmd',
      },
    })),
    orders: ORDERS.map((o) =>
      o.id === 'o1' ? { ...o, coupon_code: 'early', source_code: 'ig' } : o,
    ),
    cancellations: CANCELS,
    links: { ig: 'Instagram' },
    results: null,
    waitlist: [],
    feedback: [
      { rating: 9, tags: ['fast'], created_at: '2026-12-10T10:00:00+00:00' },
    ],
    sourcesReady: true,
    today: '2026-12-24',
  };
  const all = buildSections(input);
  const get = (key: string) => all.find((s) => s.key === key)!;

  it('counts age on the event date', () => {
    expect(ageOn('1990-01-11', '2027-01-10')).toBe(36);
    expect(ageBand(ageOn(null, '2027-01-10'))).toBe('Not given');
  });

  it('builds figures that agree with the sales report', () => {
    expect(get('summary').rows[0]).toEqual(['Collected from buyers', 1280]);
    expect(get('ticket_types').rows[0].slice(0, 6)).toEqual([
      '10K',
      1,
      1,
      1,
      10,
      10,
    ]);
    expect(get('coupons').rows).toEqual([['EARLY', 1, 2, 100, 755]]);
    expect(get('sources').rows[0][0]).toBe('Instagram');
    expect(get('gender_age').rows).toEqual([['30 to 39', 3, 0, 0, 0, 3]]);
    expect(get('check_in').rows).toEqual([
      ['10K', 1, 1, 0, 100],
      ['5K', 2, 0, 2, 0],
    ]);
    expect(get('feedback').rows).toEqual([['9', 1, 100]]);
    expect(get('results').unavailable).toBeDefined();
    expect(all.some((s) => s.key === 'events')).toBe(false);
  });

  it('keeps names and contacts out, and neutralises formulas in the CSV', () => {
    const csv = sectionCsv(get('cities'));
    expect(csv.split('\r\n')).toEqual(['City,Entries,Share', "'=cmd,3,100"]);
  });

  it('exports a section of an event and records it in the activity log', async () => {
    const inserted: unknown[] = [];
    const world = mock({ events: { data: [EV], error: null } });
    const from = world.client.from.bind(world.client) as unknown as (
      t: string,
    ) => Record<string, unknown>;
    (world.client as unknown as { from: unknown }).from = (table: string) => {
      const b = from(table);
      b.insert = (row: unknown) => {
        inserted.push(row);
        return b;
      };
      return b;
    };
    const csv = await new ReportsService(world).sectionExport(
      'org',
      null,
      'u1',
      'cities',
      {},
    );
    expect(csv).toBe('City,Entries,Share');
    expect(inserted).toEqual([
      expect.objectContaining({ action: 'report.export', actor_user_id: 'u1' }),
    ]);
  });
});
