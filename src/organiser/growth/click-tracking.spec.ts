import 'reflect-metadata';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import type { SupabaseService } from '../../supabase.service';
import { TrackClickDto } from './click-tracking.dto';
import { PublicClickController } from './click-tracking.controller';
import { ClickTrackingService } from './click-tracking.service';
import { CLICK_KINDS, summariseClicks } from './click-tracking.logic';
import { computeInsights } from './growth.logic';

const EVT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

describe('summariseClicks', () => {
  it('totals by kind and by day, in a fixed kind order', () => {
    const r = summariseClicks([
      { day: '2026-12-02', kind: 'share', count: 2 },
      { day: '2026-12-01', kind: 'register', count: 5 },
      { day: '2026-12-02', kind: 'register', count: 3 },
    ]);
    expect(r.total).toBe(10);
    expect(r.by_kind.map((k) => [k.kind, k.count])).toEqual([
      ['register', 8],
      ['share', 2],
    ]);
    expect(r.per_day.map((d) => [d.day, d.total])).toEqual([
      ['2026-12-01', 5],
      ['2026-12-02', 5],
    ]);
  });
  it('ignores unknown kinds and bad counts instead of guessing', () => {
    const r = summariseClicks([
      { day: '2026-12-01', kind: 'hack', count: 9 },
      { day: '2026-12-01', kind: 'share', count: -1 },
      { day: '2026-12-01', kind: 'share', count: Number.NaN },
    ]);
    expect(r.total).toBe(0);
    expect(r.by_kind).toEqual([]);
  });
});

describe('TrackClickDto', () => {
  const check = (o: object) =>
    validate(plainToInstance(TrackClickDto, o)).then((e) => e.length);
  it('accepts a uuid and a listed kind', async () => {
    for (const kind of CLICK_KINDS)
      expect(await check({ eventId: EVT, kind })).toBe(0);
  });
  it('rejects other kinds and a non-uuid event', async () => {
    expect(await check({ eventId: EVT, kind: 'purchase' })).toBeGreaterThan(0);
    expect(await check({ eventId: 'x', kind: 'share' })).toBeGreaterThan(0);
  });
});

describe('ClickTrackingService', () => {
  const svc = (rpc: unknown, from?: unknown) =>
    new ClickTrackingService({
      client: { rpc, from },
    } as unknown as SupabaseService);

  it('counts through the one function and passes nothing else', async () => {
    const rpc = jest.fn().mockResolvedValue({ error: null });
    await svc(rpc).record(EVT, 'share');
    expect(rpc).toHaveBeenCalledWith('record_event_click', {
      p_event_id: EVT,
      p_kind: 'share',
    });
  });
  it('stays quiet when the function is missing or the event is unknown', async () => {
    for (const code of ['42883', 'PGRST202', '23503', '42P01']) {
      const rpc = jest
        .fn()
        .mockResolvedValue({ error: { code, message: 'x' } });
      await expect(svc(rpc).record(EVT, 'share')).resolves.toBeUndefined();
    }
  });
  it('never throws, even when the request itself fails', async () => {
    const rpc = jest.fn().mockRejectedValue(new Error('network'));
    await expect(svc(rpc).record(EVT, 'share')).resolves.toBeUndefined();
  });
  it('the controller answers by awaiting the service and returns nothing', async () => {
    const rpc = jest.fn().mockResolvedValue({ error: null });
    const c = new PublicClickController(svc(rpc));
    await expect(
      c.track({ eventId: EVT, kind: 'register' }),
    ).resolves.toBeUndefined();
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  const chain = (reply: { data?: unknown; error?: unknown }) => {
    const self: Record<string, unknown> = {};
    for (const m of ['select', 'in', 'gte', 'lte', 'order'])
      self[m] = () => self;
    self.range = () =>
      Promise.resolve({ data: reply.data ?? null, error: reply.error ?? null });
    return self;
  };
  it('reads clicks back as ready', async () => {
    const from = jest.fn(() =>
      chain({ data: [{ day: '2026-12-01', kind: 'share', count: 4 }] }),
    );
    const r = await svc(jest.fn(), from).read([EVT]);
    expect(r.ready).toBe(true);
    expect(r.total).toBe(4);
  });
  it('says not ready, with zeros, when the table is missing', async () => {
    const from = jest.fn(() =>
      chain({ error: { code: '42P01', message: 'missing' } }),
    );
    const r = await svc(jest.fn(), from).read([EVT]);
    expect(r).toMatchObject({ ready: false, total: 0, by_kind: [] });
  });
});

describe('computeInsights state split', () => {
  const t = (id: string, city: string | null) => ({
    id,
    order_id: 'o' + id,
    event_id: EVT,
    category_id: null,
    status: 'confirmed',
    created_at: '2026-12-01T05:00:00Z',
    participants: { email: id + '@x.in', city },
  });
  const base = {
    tickets: [t('1', 'pune'), t('2', 'mumbai'), t('3', null), t('4', 'pune')],
    orders: [],
    scopeEventIds: [EVT],
    labels: {},
    links: [],
  };
  it('splits by state, tidies the spelling and counts the unanswered', () => {
    const r = computeInsights({
      ...base,
      stateByTicket: { '1': 'maharashtra', '2': ' MAHARASHTRA ', '4': 'goa' },
    });
    expect(r.states.top.map((s) => [s.state, s.count])).toEqual([
      ['Maharashtra', 2],
      ['Goa', 1],
    ]);
    expect(r.states.with_state).toBe(3);
    expect(r.states.without_state).toBe(1);
    expect(r.cities.top[0]).toMatchObject({ city: 'Pune', count: 2 });
  });
  it('reports no state at all when nobody was asked, never a made-up split', () => {
    const r = computeInsights(base);
    expect(r.states).toMatchObject({
      top: [],
      with_state: 0,
      without_state: 4,
    });
  });
});

describe('landing page A/B counter (GA-074)', () => {
  it('counts through the one function and never throws', async () => {
    const rpc = jest.fn().mockResolvedValue({ error: null });
    const service = new ClickTrackingService({
      client: { rpc },
    } as unknown as SupabaseService);
    await new PublicClickController(service).experiment({
      eventId: EVT,
      variant: 'b',
      kind: 'view',
    });
    expect(rpc).toHaveBeenCalledWith('record_landing_experiment', {
      p_event_id: EVT,
      p_variant: 'b',
      p_kind: 'view',
    });
    rpc.mockRejectedValue(new Error('down'));
    await expect(
      service.recordExperiment(EVT, 'a', 'register'),
    ).resolves.toBeUndefined();
  });
});
