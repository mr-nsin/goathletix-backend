import { HttpException } from '@nestjs/common';
import type { SupabaseService } from '../../supabase.service';
import { attributeOrder } from './attribution';
import { LuckyDrawService } from './lucky-draw.service';
import { TrackingLinksService } from './tracking-links.service';

const ORG = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const EVT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const DRAW = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const WIN = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

type Op = [string, unknown[]];
interface Call {
  table: string;
  ops: Op[];
}
type Reply = { data?: unknown; error?: { code?: string; message: string } };

/** A chainable fake client: `respond` answers every query from the table and the operations used. */
function fake(respond: (c: Call) => Reply) {
  const calls: Call[] = [];
  const from = (table: string) => {
    const call: Call = { table, ops: [] };
    calls.push(call);
    const settle = () => {
      const r = respond(call);
      return { data: r.data ?? null, error: r.error ?? null, count: 0 };
    };
    const target: Record<string, unknown> = {
      then: (done: (r: unknown) => unknown, fail?: (e: unknown) => unknown) =>
        Promise.resolve(settle()).then(done, fail),
      single: () => {
        call.ops.push(['single', []]);
        return Promise.resolve(settle());
      },
      maybeSingle: () => {
        call.ops.push(['maybeSingle', []]);
        return Promise.resolve(settle());
      },
    };
    const self: unknown = new Proxy(target, {
      get(t, prop: string) {
        if (prop in t) return t[prop];
        return (...args: unknown[]) => {
          call.ops.push([prop, args]);
          return self;
        };
      },
    });
    return self;
  };
  return {
    supabase: { client: { from } } as unknown as SupabaseService,
    calls,
  };
}
const has = (c: Call, op: string) => c.ops.some(([n]) => n === op);
const eqArg = (c: Call, col: string) =>
  c.ops.find(([n, a]) => n === 'eq' && a[0] === col)?.[1][1];
const status = (e: unknown) => (e as HttpException).getStatus();

const OWN_EVENT = { id: EVT, event_name: 'Spring Run' };

describe('TrackingLinksService', () => {
  it('creates a campaign link with a generated code and no commission', async () => {
    const { supabase, calls } = fake((c) => {
      if (c.table === 'events') return { data: OWN_EVENT };
      if (c.table === 'organiser_tracking_links' && has(c, 'insert'))
        return { data: { id: 'l1', code: 'abc' } };
      return {};
    });
    const out = await new TrackingLinksService(supabase).create(ORG, USER, {
      eventId: EVT,
      kind: 'campaign',
      name: 'Spring email',
      commissionType: 'percent',
      commissionValue: 10,
    });
    expect(out).toMatchObject({ id: 'l1' });
    const insert = calls.find((c) => has(c, 'insert'));
    const row = insert?.ops.find(([n]) => n === 'insert')?.[1][0] as Record<
      string,
      unknown
    >;
    expect(row.organizer_id).toBe(ORG);
    expect(row.commission_type).toBe('none'); // commission is for affiliates only
    expect(row.code).toMatch(/^[a-z0-9]{7}$/);
  });

  it('refuses a percent above 100 and a code that is already used', async () => {
    const dup = fake((c) =>
      c.table === 'events'
        ? { data: OWN_EVENT }
        : { error: { code: '23505', message: 'duplicate' } },
    );
    const svc = new TrackingLinksService(dup.supabase);
    await expect(
      svc.create(ORG, USER, {
        eventId: EVT,
        kind: 'affiliate',
        name: 'Asha',
        commissionType: 'percent',
        commissionValue: 150,
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      svc.create(ORG, USER, {
        eventId: EVT,
        kind: 'campaign',
        name: 'X1',
        code: 'taken-1',
      }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('answers 503 with a clear message when the table is missing, never a 500', async () => {
    const { supabase } = fake((c) =>
      c.table === 'events'
        ? { data: OWN_EVENT }
        : { error: { code: '42P01', message: 'relation missing' } },
    );
    const err = await new TrackingLinksService(supabase)
      .create(ORG, USER, { eventId: EVT, kind: 'campaign', name: 'Test' })
      .catch((e: unknown) => e);
    expect(status(err)).toBe(503);
    expect((err as Error).message).toMatch(/not set up yet/);
  });

  it('lists links with registrations, money and commission due', async () => {
    const { supabase } = fake((c) => {
      if (c.table === 'organiser_tracking_links')
        return {
          data: [
            {
              id: 'l1',
              event_id: EVT,
              kind: 'affiliate',
              name: 'Asha',
              code: 'asha',
              contact_name: 'Asha',
              contact_email: 'a@x.com',
              commission_type: 'percent',
              commission_value: 10,
              note: null,
              is_active: true,
              created_at: '2026-12-01T00:00:00Z',
            },
          ],
        };
      if (c.table === 'events') return { data: [OWN_EVENT] };
      if (c.table === 'orders')
        return {
          data: [
            {
              id: 'o1',
              status: 'paid',
              total_inr: 1000,
              source_code: 'asha',
              event_context_id: EVT,
            },
          ],
        };
      if (c.table === 'tickets')
        return { data: [{ order_id: 'o1', status: 'confirmed' }] };
      return {};
    });
    const out = await new TrackingLinksService(supabase).list(ORG, {});
    expect(out.attribution_ready).toBe(true);
    expect(out.links[0]).toMatchObject({
      event_name: 'Spring Run',
      stats: { registrations: 1, collected_inr: 1000 },
      commission_due_inr: 100,
    });
  });

  it('lists calmly when the table is missing', async () => {
    const { supabase } = fake(() => ({
      error: { code: 'PGRST205', message: 'no table' },
    }));
    const out = await new TrackingLinksService(supabase).list(ORG, {});
    expect(out).toMatchObject({ links: [], setup_needed: true });
  });

  it('reads stats as not ready when orders.source_code is missing', async () => {
    const { supabase } = fake((c) => {
      if (c.table === 'organiser_tracking_links')
        return {
          data: [
            {
              id: 'l1',
              event_id: EVT,
              kind: 'campaign',
              name: 'A',
              code: 'abc',
              commission_type: 'none',
              commission_value: 0,
              is_active: true,
              created_at: '2026-12-01T00:00:00Z',
            },
          ],
        };
      if (c.table === 'events') return { data: [OWN_EVENT] };
      if (c.table === 'orders')
        return { error: { code: '42703', message: 'no column' } };
      return {};
    });
    const out = await new TrackingLinksService(supabase).list(ORG, {});
    expect(out.attribution_ready).toBe(false);
    expect(out.links[0].stats.registrations).toBe(0);
  });
});

describe('attributeOrder', () => {
  it('ignores a code that is not valid or not an active link of the event', async () => {
    const none = fake(() => ({ data: null }));
    await attributeOrder(none.supabase, EVT, 'o1', 'bad code!');
    expect(none.calls).toHaveLength(0);
    await attributeOrder(none.supabase, EVT, 'o1', 'unknown1');
    expect(none.calls.some((c) => c.table === 'orders')).toBe(false);
  });

  it('stores the code on the order of the same event', async () => {
    const { supabase, calls } = fake((c) =>
      c.table === 'organiser_tracking_links' ? { data: { id: 'l1' } } : {},
    );
    await attributeOrder(supabase, EVT, 'o1', 'Spring-10');
    const upd = calls.find((c) => c.table === 'orders');
    expect(upd?.ops.find(([n]) => n === 'update')?.[1][0]).toEqual({
      source_code: 'spring-10',
    });
    expect(eqArg(upd as Call, 'event_context_id')).toBe(EVT);
  });

  it('never throws when the database call fails', async () => {
    const { supabase } = fake(() => ({
      error: { code: '42P01', message: 'missing' },
    }));
    await expect(
      attributeOrder(supabase, EVT, 'o1', 'spring-10'),
    ).resolves.toBeUndefined();
  });
});

const ticket = (id: string, pid: string, name: string) => ({
  id,
  ticket_number: `T-${id}`,
  bib_number: null,
  participant_id: pid,
  participants: { full_name: name },
});

describe('LuckyDrawService', () => {
  const draw = {
    id: DRAW,
    event_id: EVT,
    prize_label: 'Shoes',
    requested_count: 1,
    ticket_type_id: null,
    checked_in_only: false,
    pool_size: 3,
    draw_code: 'ABC',
    created_at: '2026-12-01T00:00:00Z',
  };

  it('picks distinct winners from confirmed people and stores the draw', async () => {
    const people = [
      ticket('1', 'p1', 'Asha'),
      ticket('2', 'p2', 'Ben'),
      ticket('3', 'p3', 'Chitra'),
      ticket('4', 'p3', 'Chitra'), // second ticket of the same person
    ];
    const { supabase, calls } = fake((c) => {
      if (c.table === 'events') return { data: OWN_EVENT };
      if (c.table === 'tickets') return { data: people };
      if (c.table === 'organiser_draws') return { data: draw };
      if (c.table === 'organiser_draw_winners' && has(c, 'insert'))
        return {
          data: c.ops.find(([n]) => n === 'insert')?.[1][0] ?? [],
        };
      return {};
    });
    const out = await new LuckyDrawService(supabase).run(ORG, USER, {
      eventId: EVT,
      count: 2,
    });
    expect(out.winners).toHaveLength(2);
    expect(new Set(out.winners.map((w) => w.participant_id)).size).toBe(2);
    const pool = calls.find((c) => c.table === 'tickets');
    expect(pool?.ops.find(([n]) => n === 'in')?.[1][1]).toEqual([
      'confirmed',
      'checked_in',
    ]);
  });

  it('leaves out earlier winners (by email) when asked and reports the smaller pool', async () => {
    const withEmail = (
      id: string,
      pid: string,
      name: string,
      email: string,
    ) => ({
      ...ticket(id, pid, name),
      participants: { full_name: name, email },
    });
    const people = [
      withEmail('1', 'p1', 'Asha', 'asha@x.com'),
      withEmail('2', 'p2', 'Ben', 'ben@x.com'),
      withEmail('3', 'p3', 'Chitra', 'chitra@x.com'),
    ];
    const { supabase, calls } = fake((c) => {
      if (c.table === 'events') return { data: OWN_EVENT };
      if (c.table === 'tickets') return { data: people };
      if (c.table === 'participants')
        return { data: [{ id: 'old', email: 'ASHA@x.com' }] };
      if (c.table === 'organiser_draws') return { data: draw };
      if (c.table === 'organiser_draw_winners' && has(c, 'insert'))
        return { data: c.ops.find(([n]) => n === 'insert')?.[1][0] ?? [] };
      if (c.table === 'organiser_draw_winners')
        return {
          data: [
            {
              id: WIN,
              draw_id: DRAW,
              ticket_id: 'zz',
              participant_id: 'old',
              status: 'won',
            },
          ],
        };
      return {};
    });
    const out = await new LuckyDrawService(supabase).run(ORG, USER, {
      eventId: EVT,
      count: 2,
      excludePreviousWinners: true,
    });
    expect(out.winners.map((w) => w.participant_id).sort()).toEqual([
      'p2',
      'p3',
    ]);
    const saved = calls.find(
      (c) => c.table === 'organiser_draws' && has(c, 'insert'),
    );
    expect(saved?.ops.find(([n]) => n === 'insert')?.[1][0]).toMatchObject({
      pool_size: 2,
    });
    const lookup = calls.find(
      (c) => c.table === 'organiser_draw_winners' && !has(c, 'insert'),
    );
    expect(eqArg(lookup as Call, 'status')).toBe('won');
    expect(eqArg(lookup as Call, 'event_id')).toBe(EVT);
  });

  it('refuses to draw more winners than people', async () => {
    const { supabase } = fake((c) => {
      if (c.table === 'events') return { data: OWN_EVENT };
      if (c.table === 'tickets') return { data: [ticket('1', 'p1', 'Asha')] };
      return {};
    });
    await expect(
      new LuckyDrawService(supabase).run(ORG, USER, { eventId: EVT, count: 5 }),
    ).rejects.toMatchObject({ status: 422 });
  });

  it('draws only checked-in people when asked', async () => {
    const { supabase, calls } = fake((c) => {
      if (c.table === 'events') return { data: OWN_EVENT };
      return { data: [] };
    });
    await expect(
      new LuckyDrawService(supabase).run(ORG, USER, {
        eventId: EVT,
        count: 1,
        checkedInOnly: true,
      }),
    ).rejects.toMatchObject({ status: 422 });
    const pool = calls.find((c) => c.table === 'tickets');
    expect(pool?.ops.find(([n]) => n === 'in')?.[1][1]).toEqual(['checked_in']);
  });

  it('redraw keeps the old winner on the record and never picks a previous winner', async () => {
    const winners = [
      {
        id: WIN,
        draw_id: DRAW,
        ticket_id: '1',
        participant_id: 'p1',
        position: 1,
        status: 'won',
        name: 'Asha',
        ticket_number: 'T-1',
        bib_number: null,
        replaces_winner_id: null,
        redraw_reason: null,
        created_at: '2026-12-01T00:00:00Z',
      },
    ];
    const { supabase, calls } = fake((c) => {
      if (c.table === 'organiser_draws')
        return has(c, 'maybeSingle')
          ? { data: draw }
          : { data: [{ id: DRAW, exclude_previous_winners: false }] };
      if (c.table === 'organiser_draw_winners') {
        if (has(c, 'insert'))
          return { data: { id: 'new', status: 'won', name: 'Ben' } };
        if (has(c, 'update')) return { data: [{ id: WIN }] };
        if (has(c, 'maybeSingle')) return { data: winners[0] };
        return { data: winners };
      }
      if (c.table === 'tickets')
        return { data: [ticket('1', 'p1', 'Asha'), ticket('2', 'p2', 'Ben')] };
      return {};
    });
    const out = await new LuckyDrawService(supabase).redraw(
      ORG,
      USER,
      DRAW,
      WIN,
      { reason: 'not present' },
    );
    expect(out).toMatchObject({ name: 'Ben' });
    const claim = calls.find((c) => has(c, 'update'));
    expect(claim?.ops.find(([n]) => n === 'update')?.[1][0]).toMatchObject({
      status: 'redrawn',
      redraw_reason: 'not present',
    });
    expect(eqArg(claim as Call, 'status')).toBe('won');
    const insert = calls.find(
      (c) => c.table === 'organiser_draw_winners' && has(c, 'insert'),
    );
    expect(insert?.ops.find(([n]) => n === 'insert')?.[1][0]).toMatchObject({
      participant_id: 'p2',
      replaces_winner_id: WIN,
    });
  });

  it('a redraw of a draw that skipped earlier winners skips them too', async () => {
    const won = (id: string, participant: string) => ({
      id,
      draw_id: id === WIN ? DRAW : 'other-draw',
      ticket_id: participant,
      participant_id: participant,
      position: 1,
      status: 'won',
      name: participant,
      ticket_number: null,
      bib_number: null,
      replaces_winner_id: null,
      redraw_reason: null,
      created_at: '2026-12-01T00:00:00Z',
    });
    const { supabase, calls } = fake((c) => {
      if (c.table === 'organiser_draws')
        return has(c, 'maybeSingle')
          ? { data: draw }
          : { data: [{ id: DRAW, exclude_previous_winners: true }] };
      if (c.table === 'organiser_draw_winners') {
        if (has(c, 'insert'))
          return { data: { id: 'new', status: 'won', name: 'Cy' } };
        if (has(c, 'update')) return { data: [{ id: WIN }] };
        if (has(c, 'maybeSingle')) return { data: won(WIN, 'p1') };
        // this draw's winners vs every earlier winner of the event
        return has(c, 'in')
          ? { data: [won(WIN, 'p1')] }
          : { data: [won(WIN, 'p1'), won('w-old', 'p2')] };
      }
      if (c.table === 'participants') return { data: [] };
      if (c.table === 'tickets')
        return {
          data: [
            ticket('1', 'p1', 'Asha'),
            ticket('2', 'p2', 'Ben'),
            ticket('3', 'p3', 'Cy'),
          ],
        };
      return {};
    });
    await new LuckyDrawService(supabase).redraw(ORG, USER, DRAW, WIN, {});
    const insert = calls.find(
      (c) => c.table === 'organiser_draw_winners' && has(c, 'insert'),
    );
    expect(insert?.ops.find(([n]) => n === 'insert')?.[1][0]).toMatchObject({
      participant_id: 'p3',
    });
  });

  it('saves the skip-earlier-winners choice on the draw', async () => {
    const { supabase, calls } = fake((c) => {
      if (c.table === 'events') return { data: OWN_EVENT };
      if (c.table === 'organiser_draws') return { data: draw };
      if (c.table === 'organiser_draw_winners')
        return has(c, 'insert') ? { data: [] } : { data: [] };
      if (c.table === 'participants') return { data: [] };
      if (c.table === 'tickets') return { data: [ticket('1', 'p1', 'Asha')] };
      return {};
    });
    const out = await new LuckyDrawService(supabase).run(ORG, USER, {
      eventId: EVT,
      count: 1,
      excludePreviousWinners: true,
    });
    const saved = calls.find(
      (c) => c.table === 'organiser_draws' && has(c, 'insert'),
    );
    expect(saved?.ops.find(([n]) => n === 'insert')?.[1][0]).toMatchObject({
      exclude_previous_winners: true,
    });
    expect(out.exclude_previous_winners).toBe(true);
  });

  it('refuses to redraw a winner that was already replaced', async () => {
    const { supabase } = fake((c) => {
      if (c.table === 'organiser_draws') return { data: draw };
      return { data: { id: WIN, status: 'redrawn' } };
    });
    await expect(
      new LuckyDrawService(supabase).redraw(ORG, USER, DRAW, WIN, {}),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('exports winners as CSV with the replaced ones marked', async () => {
    const { supabase } = fake((c) => {
      if (c.table === 'organiser_draws') return { data: draw };
      if (c.table === 'organiser_draw_winners')
        return {
          data: [
            {
              id: 'w1',
              draw_id: DRAW,
              ticket_id: '1',
              participant_id: 'p1',
              position: 1,
              status: 'redrawn',
              name: '=cmd',
              ticket_number: 'T-1',
              bib_number: '12',
              replaces_winner_id: null,
              redraw_reason: 'absent',
              created_at: '2026-12-01T00:00:00Z',
            },
          ],
        };
      if (c.table === 'participants')
        return { data: [{ id: 'p1', email: 'a@x.com', phone: '9999999999' }] };
      return {};
    });
    const csv = await new LuckyDrawService(supabase).winnersCsv(
      ORG,
      USER,
      DRAW,
    );
    expect(csv).toContain('Redrawn (replaced)');
    expect(csv).toContain("'=cmd"); // formula-safe
    expect(csv).toContain('a@x.com');
  });
});
