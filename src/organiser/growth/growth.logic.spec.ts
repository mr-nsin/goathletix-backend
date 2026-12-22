import {
  commissionDue,
  computeInsights,
  dedupeCandidates,
  excludeWinners,
  generateCode,
  normaliseCode,
  pickWinners,
  statsByCode,
} from './growth.logic';

describe('codes', () => {
  it('generates valid, distinct-looking codes', () => {
    const codes = new Set(Array.from({ length: 50 }, () => generateCode()));
    expect(codes.size).toBeGreaterThan(45);
    for (const c of codes) expect(normaliseCode(c)).toBe(c);
  });
  it('normalises case and refuses junk', () => {
    expect(normaliseCode('  Spring-10 ')).toBe('spring-10');
    expect(normaliseCode('a')).toBeNull();
    expect(normaliseCode('bad code')).toBeNull();
    expect(normaliseCode("x'; drop")).toBeNull();
    expect(normaliseCode(42)).toBeNull();
  });
});

describe('commissionDue', () => {
  it('percent of money collected, rounded', () => {
    expect(commissionDue({ type: 'percent', value: 10 }, 1999, 3)).toBe(200);
  });
  it('flat per paid registration', () => {
    expect(commissionDue({ type: 'flat', value: 50 }, 5000, 4)).toBe(200);
  });
  it('nothing when there is no commission', () => {
    expect(commissionDue({ type: 'none', value: 0 }, 5000, 4)).toBe(0);
  });
});

describe('statsByCode', () => {
  it('counts registrations and collected money, skipping cancelled tickets and unpaid money', () => {
    const stats = statsByCode(
      [
        { id: 'o1', status: 'paid', total_inr: 1000, source_code: 'a' },
        {
          id: 'o2',
          status: 'pending_payment',
          total_inr: 500,
          source_code: 'a',
        },
        { id: 'o3', status: 'paid', total_inr: 300, source_code: 'b' },
      ],
      [
        { order_id: 'o1', status: 'confirmed' },
        { order_id: 'o1', status: 'cancelled' },
        { order_id: 'o2', status: 'reserved' },
        { order_id: 'o3', status: 'confirmed' },
      ],
    );
    expect(stats.get('a')).toEqual({
      orders: 2,
      registrations: 2,
      paid_registrations: 1,
      collected_inr: 1000,
    });
    expect(stats.get('b')?.collected_inr).toBe(300);
  });
});

describe('pickWinners', () => {
  it('returns distinct entries, never more than the pool', () => {
    const pool = Array.from({ length: 20 }, (_, i) => i);
    const got = pickWinners(pool, 5);
    expect(new Set(got).size).toBe(5);
    expect(pickWinners(pool, 99)).toHaveLength(20);
    expect(pickWinners([], 3)).toEqual([]);
  });
  it('does not change the input and uses the injected random source', () => {
    const pool = [1, 2, 3, 4];
    const got = pickWinners(pool, 2, () => 0);
    expect(pool).toEqual([1, 2, 3, 4]);
    expect(got).toEqual([1, 2]);
  });
  it('is not biased: every entry wins sometimes', () => {
    const seen = new Set<number>();
    for (let i = 0; i < 400; i++) seen.add(pickWinners([1, 2, 3, 4], 1)[0]);
    expect(seen.size).toBe(4);
  });
});

describe('dedupeCandidates', () => {
  it('keeps one entry per person', () => {
    const base = { name: 'x', ticket_number: null, bib_number: null };
    const out = dedupeCandidates([
      { ...base, ticket_id: 't1', participant_id: 'p1' },
      { ...base, ticket_id: 't2', participant_id: 'p1' },
      { ...base, ticket_id: 't3', participant_id: null },
    ]);
    expect(out.map((c) => c.ticket_id)).toEqual(['t1', 't3']);
  });
});

describe('excludeWinners', () => {
  const base = { name: 'x', ticket_number: null, bib_number: null };
  const pool = [
    { ...base, ticket_id: 't1', participant_id: 'p1', email: 'Asha@X.com' },
    { ...base, ticket_id: 't2', participant_id: 'p2', email: 'ben@x.com' },
    { ...base, ticket_id: 't3', participant_id: 'p3', email: null },
    { ...base, ticket_id: 't4', participant_id: null, email: null },
  ];
  it('matches by email regardless of case, even for another participant record', () => {
    const out = excludeWinners(pool, [
      { ticket_id: 'old', participant_id: 'pX', email: ' asha@x.com ' },
    ]);
    expect(out.map((c) => c.ticket_id)).toEqual(['t2', 't3', 't4']);
  });
  it('falls back to participant id and then ticket id', () => {
    const out = excludeWinners(pool, [
      { ticket_id: 'o1', participant_id: 'p3', email: null },
      { ticket_id: 't4', participant_id: null, email: null },
    ]);
    expect(out.map((c) => c.ticket_id)).toEqual(['t1', 't2']);
  });
  it('keeps everyone when there are no earlier winners', () => {
    expect(excludeWinners(pool, [])).toHaveLength(4);
  });
});

describe('computeInsights', () => {
  const tickets = [
    {
      id: 't1',
      order_id: 'o1',
      event_id: 'e1',
      category_id: 'c1',
      status: 'confirmed',
      created_at: '2026-12-01T10:00:00Z',
      participants: { email: 'a@x.com', city: 'pune' },
    },
    {
      id: 't2',
      order_id: 'o2',
      event_id: 'e1',
      category_id: 'c2',
      status: 'confirmed',
      created_at: '2026-12-01T12:00:00Z',
      participants: { email: 'B@x.com', city: ' Pune ' },
    },
    {
      id: 't3',
      order_id: 'o3',
      event_id: 'e2',
      category_id: 'c1',
      status: 'confirmed',
      created_at: '2026-12-03T10:00:00Z',
      participants: { email: 'a@x.com', city: null },
    },
    {
      id: 't4',
      order_id: 'o1',
      event_id: 'e1',
      category_id: 'c1',
      status: 'cancelled',
      created_at: '2026-12-02T10:00:00Z',
      participants: { email: 'z@x.com' },
    },
  ];
  const orders = [
    { id: 'o1', status: 'paid', total_inr: 500, source_code: 'spring' },
    { id: 'o2', status: 'paid', total_inr: 700, source_code: null },
    { id: 'o3', status: 'paid', total_inr: 400, source_code: null },
  ];
  const base = {
    tickets,
    orders,
    labels: { c1: '10 km', c2: '5 km' },
    links: [{ code: 'spring', name: 'Spring email', kind: 'campaign' }],
  };

  it('aggregates one event and spots a repeat person across events', () => {
    const r = computeInsights({ ...base, scopeEventIds: ['e1'] });
    expect(r.registrations).toBe(2);
    expect(r.registrations_per_day).toEqual([{ day: '2026-12-01', count: 2 }]);
    expect(r.ticket_mix.map((m) => m.label).sort()).toEqual(['10 km', '5 km']);
    expect(r.cities.top).toEqual([{ city: 'Pune', count: 2, share: 100 }]);
    expect(r.people).toMatchObject({ with_email: 2, returning: 1, new: 1 });
    expect(r.sources.find((s) => s.code === 'spring')).toMatchObject({
      label: 'Spring email',
      registrations: 1,
      collected_inr: 500,
    });
    expect(r.sources.find((s) => s.code === null)?.label).toBe('Direct');
    expect(r.views).toBeNull();
  });

  it('honours the period and omits the view rate when a period is set', () => {
    const r = computeInsights({
      ...base,
      scopeEventIds: ['e1', 'e2'],
      from: '2026-12-03',
      views: 100,
    });
    expect(r.registrations).toBe(1);
    expect(r.views).toEqual({ total: 100, conversion_rate: null });
  });

  it('computes a conversion rate from views when there is no period', () => {
    const r = computeInsights({
      ...base,
      scopeEventIds: ['e1', 'e2'],
      views: 30,
    });
    expect(r.views).toEqual({ total: 30, conversion_rate: 10 });
  });

  it('answers an empty organiser without dividing by zero', () => {
    const r = computeInsights({
      tickets: [],
      orders: [],
      scopeEventIds: [],
      labels: {},
      links: [],
    });
    expect(r.registrations).toBe(0);
    expect(r.people.returning_rate).toBe(0);
    expect(r.ticket_mix).toEqual([]);
  });
});
