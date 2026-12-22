import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { OrganiserCouponsService } from './organiser-coupons.service';
import { OrganiserParticipantsService } from './organiser-participants.service';
import { summarise, type InsightTicket } from './organiser-participants.logic';
import type { SupabaseService } from '../supabase.service';

type Result = { data: unknown; error: unknown; count?: number };
type Call = { table: string; method: string; args: unknown[] };

/** Each from() takes the next queued result; every builder call is recorded. */
function supabaseWith(...results: Result[]) {
  const calls: Call[] = [];
  const rpcResults: Result[] = [];
  const from = (table: string) => {
    const result = results.shift() ?? { data: null, error: null };
    const builder: Record<string, unknown> = {
      then: (done: (r: Result) => unknown) =>
        Promise.resolve(result).then(done),
    };
    for (const method of [
      'select',
      'insert',
      'update',
      'eq',
      'in',
      'is',
      'not',
      'or',
      'order',
      'range',
      'single',
      'maybeSingle',
    ]) {
      builder[method] = (...args: unknown[]) => {
        calls.push({ table, method, args });
        return builder;
      };
    }
    return builder;
  };
  const rpc = (name: string, args: unknown) => {
    calls.push({ table: `rpc:${name}`, method: 'rpc', args: [args] });
    const r = rpcResults.shift() ?? {
      data: null,
      error: { code: '42883', message: 'function not found' },
    };
    return Promise.resolve(r);
  };
  const supabase = { client: { from, rpc } } as unknown as SupabaseService;
  const argsOf = (table: string, method: string) =>
    calls
      .filter((c) => c.table === table && c.method === method)
      .map((c) => c.args);
  const queueRpc = (...rs: Result[]) => rpcResults.push(...rs);
  return { supabase, argsOf, queueRpc };
}

const ok = (data: unknown, count?: number): Result => ({
  data,
  error: null,
  count,
});
const fail = (code: string): Result => ({
  data: null,
  error: { code, message: 'db' },
});

const ticket = (over: Partial<InsightTicket> = {}): InsightTicket => ({
  status: 'confirmed',
  price_inr: 1000,
  discount_inr: 0,
  created_at: '2026-12-10T04:00:00Z',
  attendee_gender: 'female',
  attendee_birth_year: 1996,
  ...over,
});

const NOW = new Date('2026-12-10T12:00:00Z');

describe('summarise', () => {
  it('counts only paid tickets as revenue and excludes cancelled ones', () => {
    const result = summarise(
      [
        ticket({ discount_inr: 100 }),
        ticket({ status: 'reserved' }),
        ticket({ status: 'checked_in' }),
        ticket({ status: 'cancelled' }),
      ],
      30,
      NOW,
    );

    expect(result.totals).toMatchObject({
      registrations: 3,
      paid: 2,
      pending: 1,
      checkedIn: 1,
      cancelled: 1,
      revenueInr: 1900,
    });
  });

  it('splits the current period from the previous one and dates days in IST', () => {
    const result = summarise(
      [
        // 19:00 UTC on the 9th is already the 10th in India
        ticket({ created_at: '2026-12-09T19:00:00Z' }),
        ticket({ created_at: '2026-12-01T06:00:00Z' }),
      ],
      7,
      NOW,
    );

    expect(result.today.registrations).toBe(1);
    expect(result.current.registrations).toBe(1);
    expect(result.previous.registrations).toBe(1);
    expect(result.series).toHaveLength(7);
    expect(result.series[6]).toEqual({
      day: '2026-12-10',
      registrations: 1,
      revenueInr: 1000,
    });
  });
});

describe('summarise pending value', () => {
  it('adds up unpaid entries separately from collected revenue', () => {
    const result = summarise(
      [
        ticket(),
        ticket({ status: 'reserved', price_inr: 700, discount_inr: 200 }),
        ticket({ status: 'cancelled', price_inr: 900 }),
      ],
      30,
      NOW,
    );
    expect(result.totals.pendingInr).toBe(500);
    expect(result.totals.revenueInr).toBe(1000);
  });
});

describe('OrganiserParticipantsService overview cache', () => {
  const idle = () => ok([]);

  it('answers a repeat call for the same organiser, event and range from memory', async () => {
    const { supabase, argsOf } = supabaseWith(idle(), idle());
    const service = new OrganiserParticipantsService(supabase);
    await service.overview('org-1', { days: 30 });
    await service.overview('org-1', { days: 30 });
    expect(argsOf('tickets', 'select')).toHaveLength(1);
  });

  it('never shares an entry between organisers or ranges', async () => {
    const { supabase, argsOf } = supabaseWith(
      idle(),
      idle(),
      idle(),
      idle(),
      idle(),
      idle(),
    );
    const service = new OrganiserParticipantsService(supabase);
    await service.overview('org-1', { days: 30 });
    await service.overview('org-2', { days: 30 });
    await service.overview('org-1', { days: 7 });
    expect(argsOf('tickets', 'select')).toHaveLength(3);
  });

  it('does not keep a failed load', async () => {
    const { supabase, argsOf } = supabaseWith(fail('XX000'), idle(), idle());
    const service = new OrganiserParticipantsService(supabase);
    await expect(service.overview('org-1', { days: 30 })).rejects.toBeDefined();
    await service.overview('org-1', { days: 30 });
    expect(argsOf('tickets', 'select')).toHaveLength(2);
  });

  it('reloads once the 30 seconds are over', async () => {
    jest.useFakeTimers();
    try {
      const { supabase, argsOf } = supabaseWith(idle(), idle(), idle(), idle());
      const service = new OrganiserParticipantsService(supabase);
      await service.overview('org-1', { days: 30 });
      jest.setSystemTime(Date.now() + 31_000);
      await service.overview('org-1', { days: 30 });
      expect(argsOf('tickets', 'select')).toHaveLength(2);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('OrganiserParticipantsService', () => {
  it('scopes the list to the organiser and strips filter syntax from the search', async () => {
    const { supabase, argsOf } = supabaseWith(ok([], 0));

    await new OrganiserParticipantsService(supabase).list('org-1', {
      q: 'asha),status.eq.(x',
      page: 2,
      limit: 25,
    });

    expect(argsOf('tickets', 'eq')).toContainEqual([
      'events.organizer_id',
      'org-1',
    ]);
    expect(argsOf('tickets', 'range')).toEqual([[25, 49]]);
    const [[filter]] = argsOf('tickets', 'or') as [[string]];
    expect(filter).toContain('attendee_name.ilike.*asha status.eq. x*');
    expect(filter).not.toContain('(');
  });

  it("returns each ticket's form answers, defaulting to an empty object", async () => {
    const row = {
      id: 't1',
      event_id: 'e1',
      attendee_name: 'Asha',
      price_inr: 100,
      discount_inr: 0,
      status: 'confirmed',
      created_at: 'x',
      events: { event_name: 'Run' },
    };
    const { supabase, argsOf } = supabaseWith(
      ok([{ ...row, form_answers: { tshirt: 'M' } }, row], 2),
    );
    const result = await new OrganiserParticipantsService(supabase).list(
      'org-1',
      {},
    );
    expect(result.data.map((p) => p.form_answers)).toEqual([
      { tshirt: 'M' },
      {},
    ]);
    expect(result.data[0].name).toBe('Asha');
    expect(argsOf('tickets', 'select')[0][0]).toContain('form_answers');
  });

  it('does not check in an unpaid ticket', async () => {
    const { supabase, argsOf } = supabaseWith(
      ok({ id: 't1', status: 'reserved' }),
    );

    await expect(
      new OrganiserParticipantsService(supabase).update('org-1', 't1', {
        checkedIn: true,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(argsOf('tickets', 'update')).toHaveLength(0);
  });

  it('reports a ticket of another organiser as not found', async () => {
    const { supabase } = supabaseWith(ok(null));

    await expect(
      new OrganiserParticipantsService(supabase).update('org-1', 't1', {
        bib: '12',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('turns a duplicate bib into a conflict', async () => {
    const { supabase } = supabaseWith(
      ok({ id: 't1', status: 'confirmed' }),
      fail('23505'),
    );

    await expect(
      new OrganiserParticipantsService(supabase).update('org-1', 't1', {
        bib: '12',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('requires exactly one change', async () => {
    const { supabase } = supabaseWith();

    await expect(
      new OrganiserParticipantsService(supabase).update('org-1', 't1', {}),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('assigns bibs from the start number and skips numbers already used', async () => {
    const { supabase, argsOf } = supabaseWith(
      ok({ id: 'e1' }),
      ok(null), // no saved scheme
      ok([
        { id: 'a', bib_number: '101', status: 'confirmed' },
        { id: 'b', bib_number: null, status: 'confirmed' },
        { id: 'c', bib_number: null, status: 'confirmed' },
      ]),
    );

    const result = await new OrganiserParticipantsService(supabase).assignBibs(
      'org-1',
      { eventId: 'e1', start: 101 },
    );

    expect(result).toEqual({ assigned: 2, unplaced: [] });
    expect(argsOf('tickets', 'update')).toEqual([
      [{ bib_number: '102' }],
      [{ bib_number: '103' }],
    ]);
  });

  it('uses the assign_bibs RPC and decorates unplaced entries with attendee names', async () => {
    const { supabase, argsOf, queueRpc } = supabaseWith(
      ok({ id: 'e1' }),
      ok(null), // no saved scheme
      // Next from() call looks up attendee names for the unplaced entries.
      ok([{ id: 'b', attendee_name: 'Bob' }]),
    );
    queueRpc(
      ok({
        assigned: [{ ticketId: 'a', bib: '201' }],
        unplaced: [{ ticketId: 'b', reason: 'Division block is full' }],
      }),
    );

    const result = await new OrganiserParticipantsService(supabase).assignBibs(
      'org-1',
      { eventId: 'e1', start: 201 },
    );

    expect(result).toEqual({
      assigned: 1,
      unplaced: [
        {
          ticketId: 'b',
          attendeeName: 'Bob',
          reason: 'Division block is full',
        },
      ],
    });
    expect(argsOf('rpc:assign_bibs', 'rpc')).toEqual([
      [
        {
          p_event_id: 'e1',
          p_start_number: 201,
          p_division_id: null,
          p_scheme: null,
        },
      ],
    ]);
  });
});

describe('assign bibs with a custom first number and a saved scheme', () => {
  it('passes the saved prefix and padding to the RPC with the new first number', async () => {
    const { supabase, argsOf, queueRpc } = supabaseWith(
      ok({ id: 'e1' }),
      ok({
        enabled: true,
        prefix: 'M',
        start_number: 5,
        pad_digits: 3,
        ranges: [],
      }),
    );
    queueRpc(ok({ assigned: [{ ticketId: 'a', bib: 'M500' }], unplaced: [] }));
    const r = await new OrganiserParticipantsService(supabase).assignBibs(
      'org-1',
      { eventId: 'e1', start: 500 },
    );
    expect(r).toEqual({ assigned: 1, unplaced: [] });
    expect(argsOf('rpc:assign_bibs', 'rpc')).toEqual([
      [
        {
          p_event_id: 'e1',
          p_start_number: null,
          p_division_id: null,
          p_scheme: {
            prefix: 'M',
            pad_digits: 3,
            start_number: 500,
            ranges: [],
          },
        },
      ],
    ]);
  });
});

describe('assign bibs from the number scheme', () => {
  it('refuses when no start is sent and no scheme is on', async () => {
    const { supabase } = supabaseWith(ok({ id: 'e1' }), ok(null));
    await expect(
      new OrganiserParticipantsService(supabase).assignBibs('org-1', {
        eventId: 'e1',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('numbers with the saved prefix and padding', async () => {
    const { supabase, argsOf } = supabaseWith(
      ok({ id: 'e1' }),
      ok({
        enabled: true,
        prefix: 'M',
        start_number: 5,
        pad_digits: 3,
        ranges: [],
      }),
      ok([{ id: 'a', division_id: null }]),
      ok([]),
    );
    const r = await new OrganiserParticipantsService(supabase).assignBibs(
      'org-1',
      { eventId: 'e1' },
    );
    expect(r).toEqual({ assigned: 1, unplaced: [] });
    expect(argsOf('tickets', 'update')).toEqual([[{ bib_number: 'M005' }]]);
  });
});

describe('participants list answers', () => {
  it('adds the registration answers to each participant', async () => {
    const row = {
      id: 't1',
      event_id: 'e1',
      attendee_name: 'A',
      attendee_email: null,
      attendee_phone: null,
      attendee_gender: null,
      attendee_birth_year: null,
      bib_number: null,
      status: 'confirmed',
      price_inr: 0,
      discount_inr: 0,
      checked_in_at: null,
      created_at: 'x',
      form_answers: null,
      event_categories: null,
      events: { event_name: 'E' },
    };
    const { supabase } = supabaseWith(
      ok([row], 1),
      ok([{ ticket_id: 't1', field_label: 'T-shirt size', value_text: 'M' }]),
    );
    const r = await new OrganiserParticipantsService(supabase).list(
      'org-1',
      {},
    );
    expect(r.data[0].form_answers).toEqual({ 'T-shirt size': 'M' });
  });
});

describe('OrganiserCouponsService', () => {
  const coupon = {
    code: 'early10',
    discount_type: 'percent' as const,
    discount_value: 10,
  };

  it('saves the code in capitals under the organiser', async () => {
    const { supabase, argsOf } = supabaseWith(ok({ id: 'c1' }));

    await new OrganiserCouponsService(supabase).create('org-1', coupon);

    expect(argsOf('coupons', 'insert')[0][0]).toMatchObject({
      code: 'EARLY10',
      organizer_id: 'org-1',
    });
  });

  it('refuses a coupon for an event of another organiser', async () => {
    const { supabase, argsOf } = supabaseWith(ok(null));

    await expect(
      new OrganiserCouponsService(supabase).create('org-1', {
        ...coupon,
        event_id: 'e9',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(argsOf('coupons', 'insert')).toHaveLength(0);
  });

  it('rejects a percentage above 100', async () => {
    const { supabase } = supabaseWith();

    await expect(
      new OrganiserCouponsService(supabase).create('org-1', {
        ...coupon,
        discount_value: 150,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('reports a taken code as a conflict', async () => {
    const { supabase } = supabaseWith(fail('23505'));

    await expect(
      new OrganiserCouponsService(supabase).create('org-1', coupon),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
