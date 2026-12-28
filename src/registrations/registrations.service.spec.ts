import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { SupabaseService } from '../supabase.service';
import { resetLifecycleWarnings } from './registration-lifecycle';
import { RegistrationsService } from './registrations.service';

type Result = { data: unknown; error: unknown };
const ok = (data: unknown): Result => ({ data, error: null });

const EV = '22222222-2222-4222-8222-222222222222';
const CAT = '11111111-1111-4111-8111-111111111111';
const HIDDEN = '33333333-3333-4333-8333-333333333333';
const WAIVER = '44444444-4444-4444-8444-444444444444';

const day = (plus: number) =>
  new Date(Date.now() + plus * 86_400_000).toISOString().slice(0, 10);

const event = (over: Record<string, unknown> = {}) => ({
  id: EV,
  organizer_id: 'org',
  event_name: 'City 10K',
  city: 'Pune',
  start_date: day(60),
  end_date: day(60),
  status: 'upcoming',
  registration_opens_at: null,
  registration_closes_at: null,
  max_tickets_per_order: 6,
  tax_mode: 'inclusive',
  gst_rate: null,
  ticketing_mode: 'platform',
  ...over,
});
const category = (over: Record<string, unknown> = {}) => ({
  id: CAT,
  label: '10K',
  gender: 'any',
  capacity: 100,
  slots_taken: 10,
  price_inr: 500,
  min_age: null,
  max_age: null,
  is_active: true,
  is_hidden: false,
  is_sold_out: false,
  sales_start_at: null,
  sales_end_at: null,
  max_per_order: null,
  age_as_on_date: null,
  event_price_tiers: [],
  ...over,
});

interface Setup {
  tables?: Record<string, Result>;
  rpcs?: Record<string, Result>;
}

/** from() answers by table; rpc() by name. Every call is recorded. */
function mock(setup: Setup = {}) {
  const tables: Record<string, Result> = {
    events: ok(event()),
    event_settings: ok(null),
    event_categories: ok([category()]),
    event_form_fields: ok([]),
    event_fee_items: ok([]),
    waivers: ok([]),
    waiver_events: ok([]),
    orders: ok([]),
    tickets: ok(null),
    waiver_signatures: ok(null),
    coupons: ok(null),
    ...setup.tables,
  };
  const rpcs: Record<string, Result> = {
    create_registration: ok({
      order_id: 'ord',
      order_number: 'GA-1',
      status: 'pending_payment',
      total_inr: 500,
      repeat: false,
      tickets: [
        {
          id: 't1',
          ticket_number: 'GA-1-1',
          qr_payload: 'p',
          qr_svg: 's',
          participant_id: 'p1',
        },
      ],
    }),
    confirm_order_tickets: ok(1),
    release_expired_reservations: ok(0),
    ...setup.rpcs,
  };
  const calls: { table: string; method: string; args: unknown[] }[] = [];
  const rpcCalls: { name: string; args: Record<string, unknown> }[] = [];
  const from = (table: string) => {
    const b: Record<string, unknown> = {
      then: (done: (r: Result) => unknown, fail?: (e: unknown) => unknown) =>
        Promise.resolve(tables[table] ?? ok(null)).then(done, fail),
    };
    for (const m of [
      'select',
      'insert',
      'update',
      'eq',
      'is',
      'not',
      'lt',
      'in',
      'limit',
      'order',
      'maybeSingle',
      'returns',
    ])
      b[m] = (...args: unknown[]) => {
        calls.push({ table, method: m, args });
        return b;
      };
    return b;
  };
  const rpc = (name: string, args: Record<string, unknown>) => {
    rpcCalls.push({ name, args });
    return Promise.resolve(rpcs[name] ?? ok(null));
  };
  const service = new RegistrationsService({
    client: { from, rpc },
  } as unknown as SupabaseService);
  return { service, calls, rpcCalls };
}

const seat = (over: Record<string, unknown> = {}, cat = CAT) => ({
  category_id: cat,
  participant: {
    full_name: 'Asha Rao',
    gender: 'female',
    birth_date: '1990-05-05',
    email: 'asha@example.com',
  },
  ...over,
});
let n = 0;
const payload = (over: Record<string, unknown> = {}) => ({
  event_id: EV,
  buyer: {
    name: 'Asha Rao',
    email: `asha${++n}@example.com`,
    phone: '9876543210',
  },
  seats: [seat()],
  ...over,
});

const reject = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e as HttpException;
  }
  throw new Error('expected the booking to be refused');
};
const msg = (e: HttpException) => JSON.stringify(e.getResponse());

beforeEach(() => resetLifecycleWarnings());

describe('free and paid bookings', () => {
  it('confirms a free booking at once: order paid, tickets confirmed', async () => {
    const m = mock({
      tables: { event_categories: ok([category({ price_inr: 0 })]) },
      rpcs: {
        create_registration: ok({
          order_id: 'ord',
          order_number: 'GA-1',
          status: 'pending_payment',
          total_inr: 0,
          repeat: false,
          tickets: [
            {
              id: 't1',
              ticket_number: 'GA-1-1',
              qr_payload: 'p',
              qr_svg: 's',
              participant_id: 'p1',
            },
          ],
        }),
      },
    });
    const r = await m.service.create(payload());
    expect(r.status).toBe('paid');
    expect(r.ticket_status).toBe('confirmed');
    expect(m.rpcCalls.map((c) => c.name)).toContain('confirm_order_tickets');
  });

  it('finishes a retried free booking that was never confirmed', async () => {
    const m = mock({
      tables: { event_categories: ok([category({ price_inr: 0 })]) },
      rpcs: {
        create_registration: ok({
          order_id: 'ord',
          order_number: 'GA-1',
          status: 'pending_payment',
          total_inr: 0,
          repeat: true,
          tickets: [],
        }),
      },
    });
    const r = await m.service.create(
      payload({ idempotency_key: 'retry-key-1' }),
    );
    expect(r.ticket_status).toBe('confirmed');
  });

  it('keeps a paid booking pending and holds the seats for 15 minutes', async () => {
    const m = mock();
    const r = await m.service.create(payload());
    expect(r.status).toBe('pending_payment');
    expect(r.ticket_status).toBe('reserved');
    expect(r.hold_minutes).toBe(15);
    const left = new Date(r.hold_until as string).getTime() - Date.now();
    expect(left).toBeGreaterThan(14 * 60_000);
    expect(m.rpcCalls.map((c) => c.name)).not.toContain(
      'confirm_order_tickets',
    );
    expect(
      m.calls.some((c) => c.table === 'tickets' && c.method === 'update'),
    ).toBe(true);
  });

  it('confirms with plain updates when the lifecycle SQL is not applied', async () => {
    const m = mock({
      tables: { event_categories: ok([category({ price_inr: 0 })]) },
      rpcs: {
        create_registration: ok({
          order_id: 'ord',
          order_number: 'GA-1',
          status: 'pending_payment',
          total_inr: 0,
          repeat: false,
          tickets: [
            {
              id: 't1',
              ticket_number: 'GA-1-1',
              qr_payload: 'p',
              qr_svg: 's',
              participant_id: 'p1',
            },
          ],
        }),
        confirm_order_tickets: {
          data: null,
          error: {
            code: 'PGRST202',
            message: 'Could not find the function public.confirm_order_tickets',
          },
        },
      },
    });
    const r = await m.service.create(payload());
    expect(r.ticket_status).toBe('confirmed');
    expect(
      m.calls.filter((c) => c.table === 'tickets' && c.method === 'update')
        .length,
    ).toBeGreaterThanOrEqual(2);
  });
});

describe('organiser switches refuse or allow the public API', () => {
  it('registration_open off: refused (422), on: accepted', async () => {
    const closed = mock({
      tables: { event_settings: ok({ registration_open: false }) },
    });
    const e = await reject(closed.service.create(payload()));
    expect(e).toBeInstanceOf(UnprocessableEntityException);
    expect(msg(e)).toMatch(/closed registration/);
    await expect(
      mock({
        tables: { event_settings: ok({ registration_open: true }) },
      }).service.create(payload()),
    ).resolves.toBeDefined();
  });

  it('restricted and application_based: refused (403)', async () => {
    for (const flag of ['restricted', 'application_based']) {
      const e = await reject(
        mock({
          tables: { event_settings: ok({ [flag]: true }) },
        }).service.create(payload()),
      );
      expect(e).toBeInstanceOf(ForbiddenException);
    }
  });

  it('an event that already took place is closed (422)', async () => {
    const e = await reject(
      mock({
        tables: {
          events: ok(event({ start_date: day(-3), end_date: day(-2) })),
        },
      }).service.create(payload()),
    );
    expect(e).toBeInstanceOf(UnprocessableEntityException);
    expect(msg(e)).toMatch(/already taken place/);
  });

  it('ticket switched off (is_active): refused; on: accepted', async () => {
    const e = await reject(
      mock({
        tables: { event_categories: ok([category({ is_active: false })]) },
      }).service.create(payload()),
    );
    expect(e).toBeInstanceOf(UnprocessableEntityException);
    expect(msg(e)).toMatch(/not on sale/);
  });

  it('hidden ticket: refused without a code, sold with a code that unlocks it', async () => {
    const tables = {
      event_categories: ok([category({ id: HIDDEN, is_hidden: true })]),
    };
    const e = await reject(
      mock({ tables }).service.create(payload({ seats: [seat({}, HIDDEN)] })),
    );
    expect(e).toBeInstanceOf(ForbiddenException);

    const withCode = mock({
      tables: {
        ...tables,
        coupons: ok({
          id: 'k1',
          code: 'CLUB',
          discount_type: 'flat',
          discount_value: 100,
          min_order_inr: 0,
          max_discount_inr: null,
          usage_limit: null,
          used_count: 0,
          starts_at: null,
          ends_at: null,
          is_active: true,
          unlocks_category_id: HIDDEN,
          coupon_categories: [],
        }),
      },
      rpcs: { resolve_coupon: ok('k1'), redeem_coupon: ok({}) },
    });
    await expect(
      withCode.service.create(
        payload({ seats: [seat({}, HIDDEN)], coupon_code: 'club' }),
      ),
    ).resolves.toBeDefined();
  });

  it('sold out (flag or capacity): 409 with the SOLD_OUT code', async () => {
    for (const over of [{ is_sold_out: true }, { slots_taken: 100 }]) {
      const e = await reject(
        mock({
          tables: { event_categories: ok([category(over)]) },
        }).service.create(payload()),
      );
      expect(e).toBeInstanceOf(ConflictException);
      expect(msg(e)).toMatch(/SOLD_OUT/);
    }
  });

  it('sales window: not opened and ended are refused', async () => {
    for (const over of [
      { sales_start_at: new Date(Date.now() + 86_400_000).toISOString() },
      { sales_end_at: new Date(Date.now() - 86_400_000).toISOString() },
    ]) {
      const e = await reject(
        mock({
          tables: { event_categories: ok([category(over)]) },
        }).service.create(payload()),
      );
      expect(e).toBeInstanceOf(UnprocessableEntityException);
    }
  });

  it('max_per_order on a ticket type is enforced', async () => {
    const e = await reject(
      mock({
        tables: { event_categories: ok([category({ max_per_order: 1 })]) },
      }).service.create(payload({ seats: [seat(), seat()] })),
    );
    expect(msg(e)).toMatch(/At most 1/);
  });

  it('the event per-order limit is enforced', async () => {
    const e = await reject(
      mock({
        tables: { events: ok(event({ max_tickets_per_order: 1 })) },
      }).service.create(payload({ seats: [seat(), seat()] })),
    );
    expect(msg(e)).toMatch(/At most 1 tickets per order/);
  });

  it('age is taken on age_as_on_date (calendar strings), else on the event day', async () => {
    const dob = '2009-06-15'; // 17 on 2027-06-01, 18 a week later
    const adult = { min_age: 18, age_as_on_date: '2027-06-01' };
    const e = await reject(
      mock({
        tables: {
          events: ok(
            event({ start_date: '2099-12-31', end_date: '2099-12-31' }),
          ),
          event_categories: ok([category(adult)]),
        },
      }).service.create(
        payload({
          seats: [
            seat({
              participant: {
                full_name: 'Kid Rao',
                gender: 'female',
                birth_date: dob,
              },
            }),
          ],
        }),
      ),
    );
    expect(e).toBeInstanceOf(BadRequestException);
    expect(msg(e)).toMatch(/not open to age 17/);
    const later = { min_age: 18, age_as_on_date: '2027-06-30' };
    await expect(
      mock({
        tables: {
          events: ok(
            event({ start_date: '2099-12-31', end_date: '2099-12-31' }),
          ),
          event_categories: ok([category(later)]),
        },
      }).service.create(
        payload({
          seats: [
            seat({
              participant: {
                full_name: 'Kid Rao',
                gender: 'female',
                birth_date: dob,
              },
            }),
          ],
        }),
      ),
    ).resolves.toBeDefined();
  });

  it('allow_coupons off: a code is refused (403)', async () => {
    const e = await reject(
      mock({
        tables: { event_settings: ok({ allow_coupons: false }) },
      }).service.create(payload({ coupon_code: 'SAVE10' })),
    );
    expect(e).toBeInstanceOf(ForbiddenException);
  });
});

describe('coupons, waivers and fees', () => {
  const coupon = {
    id: 'k1',
    code: 'SAVE10',
    discount_type: 'percent',
    discount_value: 10,
    min_order_inr: 0,
    max_discount_inr: null,
    usage_limit: null,
    used_count: 0,
    starts_at: null,
    ends_at: null,
    is_active: true,
    unlocks_category_id: null,
    coupon_categories: [],
  };

  it('a coupon lowers the total, is stored on the order and redeemed', async () => {
    const m = mock({
      tables: { coupons: ok(coupon) },
      rpcs: { resolve_coupon: ok('k1'), redeem_coupon: ok({}) },
    });
    await m.service.create(payload({ coupon_code: 'save10' }));
    const order = (
      m.rpcCalls.find((c) => c.name === 'create_registration')!.args.p as {
        order: Record<string, unknown>;
      }
    ).order;
    expect(order).toMatchObject({
      subtotal_inr: 500,
      discount_inr: 50,
      total_inr: 450,
      coupon_code: 'SAVE10',
    });
    expect(
      m.rpcCalls.find((c) => c.name === 'redeem_coupon')!.args,
    ).toMatchObject({ p_coupon: 'k1', p_amount: 50 });
  });

  it('an unknown code is refused (422) and a used-up one is refused', async () => {
    const e = await reject(
      mock({ rpcs: { resolve_coupon: ok(null) } }).service.create(
        payload({ coupon_code: 'NOPE' }),
      ),
    );
    expect(e).toBeInstanceOf(UnprocessableEntityException);
    const used = await reject(
      mock({
        tables: { coupons: ok({ ...coupon, usage_limit: 1, used_count: 1 }) },
        rpcs: { resolve_coupon: ok('k1') },
      }).service.create(payload({ coupon_code: 'SAVE10' })),
    );
    expect(msg(used)).toMatch(/used up/);
  });

  it('a code that runs out at the last moment cancels the booking (409)', async () => {
    const m = mock({
      tables: { coupons: ok(coupon) },
      rpcs: {
        resolve_coupon: ok('k1'),
        redeem_coupon: { data: null, error: { message: 'COUPON_USED_UP' } },
      },
    });
    const e = await reject(
      m.service.create(payload({ coupon_code: 'SAVE10' })),
    );
    expect(e).toBeInstanceOf(ConflictException);
    expect(
      m.calls.some((c) => c.table === 'tickets' && c.method === 'update'),
    ).toBe(true);
  });

  const waiver = {
    id: WAIVER,
    name: 'Release',
    body: 'I agree to the terms of {event} and accept all risks.',
    guardian_body: null,
    has_minor_clause: false,
    is_required: true,
    applies_to_all_events: true,
    version: 3,
  };

  it('a required waiver that is not accepted blocks the booking (403)', async () => {
    const e = await reject(
      mock({ tables: { waivers: ok([waiver]) } }).service.create(payload()),
    );
    expect(e).toBeInstanceOf(ForbiddenException);
    expect(msg(e)).toMatch(/Accept the waiver/);
  });

  it('an accepted waiver is signed for every ticket', async () => {
    const m = mock({ tables: { waivers: ok([waiver]) } });
    await m.service.create(
      payload({ accepted_waivers: [{ waiver_id: WAIVER, version: 3 }] }),
    );
    const ins = m.calls.find(
      (c) => c.table === 'waiver_signatures' && c.method === 'insert',
    )!;
    const rows = ins.args[0] as Record<string, unknown>[];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      waiver_id: WAIVER,
      waiver_version: 3,
      method: 'checkout',
      signed_as: 'participant',
      ticket_id: 't1',
    });
    expect(String(rows[0].body_sha256)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('a waiver whose text changed is refused (409)', async () => {
    const e = await reject(
      mock({ tables: { waivers: ok([waiver]) } }).service.create(
        payload({ accepted_waivers: [{ waiver_id: WAIVER, version: 2 }] }),
      ),
    );
    expect(e).toBeInstanceOf(ConflictException);
  });

  it('a custom fee is added server-side; with no fees the total is unchanged', async () => {
    const fee = mock({
      tables: {
        event_fee_items: ok([
          { kind: 'custom_fee', name: 'Late', amount_inr: 50, is_active: true },
        ]),
      },
    });
    await fee.service.create(payload());
    const order = (
      fee.rpcCalls.find((c) => c.name === 'create_registration')!.args.p as {
        order: Record<string, number>;
      }
    ).order;
    expect(order).toMatchObject({ fee_inr: 50, total_inr: 550 });
    const none = mock();
    await none.service.create(payload());
    const o2 = (
      none.rpcCalls.find((c) => c.name === 'create_registration')!.args.p as {
        order: Record<string, number>;
      }
    ).order;
    expect(o2).toMatchObject({ fee_inr: 0, discount_inr: 0, total_inr: 500 });
  });

  it('a total that differs from what the page showed is a 409 PRICE_CHANGED with the real total', async () => {
    const m = mock({
      tables: {
        event_fee_items: ok([
          { kind: 'custom_fee', name: 'Late', amount_inr: 50, is_active: true },
        ]),
      },
    });
    const e = await reject(
      m.service.create(payload({ expected_total_inr: 500 })),
    );
    expect(e).toBeInstanceOf(ConflictException);
    expect(msg(e)).toMatch(/"total_inr":550/);
  });
});

describe('abuse limits', () => {
  it('a sixth booking from one email in an hour is refused (429)', async () => {
    const m = mock();
    const body = payload();
    for (let i = 0; i < 5; i++)
      await m.service
        .create({ ...body, buyer: { ...body.buyer } })
        .catch(() => undefined);
    const e = await reject(m.service.create(body));
    expect(e.getStatus()).toBe(429);
  });

  it('an unpaid-seat cap per contact: 4 held + 1 more is refused (429), first order is free to be large', async () => {
    const held = {
      tables: {
        orders: ok([
          {
            id: 'o1',
            tickets: [
              { status: 'reserved' },
              { status: 'reserved' },
              { status: 'reserved' },
              { status: 'reserved' },
            ],
          },
        ]),
      },
    };
    const e = await reject(mock(held).service.create(payload()));
    expect(e.getStatus()).toBe(429);
    expect(msg(e)).toMatch(/unpaid seats/);
    await expect(
      mock().service.create(
        payload({ seats: [seat(), seat(), seat(), seat(), seat()] }),
      ),
    ).resolves.toBeDefined();
  });

  describe('captcha', () => {
    const original = global.fetch;
    afterEach(() => {
      delete process.env.CAPTCHA_SECRET;
      global.fetch = original;
    });
    it('is off without CAPTCHA_SECRET', async () => {
      await expect(mock().service.create(payload())).resolves.toBeDefined();
    });
    it('when on, fails closed: no token 400, rejected token 403, verifier down 403', async () => {
      process.env.CAPTCHA_SECRET = 'secret';
      const none = await reject(mock().service.create(payload()));
      expect(none).toBeInstanceOf(BadRequestException);
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ success: false }),
      });
      const bad = await reject(
        mock().service.create(payload({ captcha_token: 'x' })),
      );
      expect(bad).toBeInstanceOf(ForbiddenException);
      global.fetch = jest.fn().mockRejectedValue(new Error('down'));
      const down = await reject(
        mock().service.create(payload({ captcha_token: 'x' })),
      );
      expect(down).toBeInstanceOf(ForbiddenException);
    });
    it('when on, a passing token books', async () => {
      process.env.CAPTCHA_SECRET = 'secret';
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ success: true }),
      });
      await expect(
        mock().service.create(payload({ captcha_token: 'good' })),
      ).resolves.toBeDefined();
    });
  });
});

describe('releasing expired holds', () => {
  it('releaseExpiredHolds uses the SQL function, and plain updates when it is missing', async () => {
    const withSql = mock({ rpcs: { release_expired_reservations: ok(3) } });
    expect(await withSql.service.releaseExpiredHolds(EV)).toBe(3);

    const without = mock({
      tables: { tickets: ok([{ id: 't9', order_id: 'o9' }]), orders: ok(null) },
      rpcs: {
        release_expired_reservations: {
          data: null,
          error: { code: '42883', message: 'function does not exist' },
        },
      },
    });
    expect(await without.service.releaseExpiredHolds(EV)).toBe(1);
    expect(
      without.calls.some((c) => c.table === 'tickets' && c.method === 'update'),
    ).toBe(true);
  });
});

describe('divisions, survey and teams', () => {
  const DIV = '55555555-5555-4555-8555-555555555555';
  const MEN = '66666666-6666-4666-8666-666666666666';
  const divs = [
    {
      id: DIV,
      name: 'Women 30 to 39',
      gender: 'female',
      min_age: 30,
      max_age: 39,
    },
    { id: MEN, name: 'Men open', gender: 'male', min_age: null, max_age: null },
  ];
  const free = ok({
    order_id: 'ord',
    order_number: 'GA-1',
    status: 'pending_payment',
    total_inr: 0,
    repeat: false,
    tickets: [
      {
        id: 't1',
        ticket_number: 'x',
        qr_payload: 'p',
        qr_svg: 's',
        participant_id: 'p1',
      },
    ],
  });
  const freeCat = ok([category({ price_inr: 0 })]);

  it('asks for a division when one fits, and saves it on the ticket', async () => {
    const m = mock({
      tables: { event_categories: freeCat, event_divisions: ok(divs) },
      rpcs: { create_registration: free },
    });
    const e = await reject(m.service.create(payload()));
    expect(msg(e)).toContain('choose a division');

    const m2 = mock({
      tables: { event_categories: freeCat, event_divisions: ok(divs) },
      rpcs: { create_registration: free },
    });
    await m2.service.create(payload({ seats: [seat({ division_id: DIV })] }));
    const update = m2.calls.find(
      (c) =>
        c.table === 'tickets' &&
        c.method === 'update' &&
        JSON.stringify(c.args).includes(DIV),
    );
    expect(update).toBeDefined();
  });

  it('refuses a division the participant does not fit (gender or age)', async () => {
    const m = mock({
      tables: { event_categories: freeCat, event_divisions: ok(divs) },
      rpcs: { create_registration: free },
    });
    const e = await reject(
      m.service.create(payload({ seats: [seat({ division_id: MEN })] })),
    );
    expect(msg(e)).toContain('not open to this participant');
    expect(m.rpcCalls.map((c) => c.name)).not.toContain('create_registration');
  });

  it('puts survey answers on every ticket and rejects extra answers', async () => {
    const m = mock({
      tables: {
        event_categories: freeCat,
        event_surveys: ok({
          is_enabled: true,
          questions: ['How did you hear about us?', 'Any message?'],
        }),
      },
      rpcs: { create_registration: free },
    });
    await m.service.create(payload({ survey_answers: ['A friend', ''] }));
    const rpc = m.rpcCalls.find((c) => c.name === 'create_registration');
    const answers = (
      rpc!.args.p as {
        tickets: {
          answers: {
            field_key: string;
            field_label: string;
            value_text: string;
          }[];
        }[];
      }
    ).tickets[0].answers;
    expect(answers).toEqual([
      expect.objectContaining({
        field_key: 'survey_pre_1',
        field_label: 'How did you hear about us?',
        value_text: 'A friend',
      }),
    ]);

    const off = mock({
      tables: { event_surveys: ok({ is_enabled: false, questions: ['x'] }) },
    });
    const e = await reject(
      off.service.create(payload({ survey_answers: ['hello'] })),
    );
    expect(msg(e)).toContain('More survey answers than questions');
  });

  it('needs a team name and a size inside the limits for a team ticket', async () => {
    const team = ok([
      category({ price_inr: 0, team_size_min: 5, team_size_max: 11 }),
    ]);
    const e1 = await reject(
      mock({ tables: { event_categories: team } }).service.create(payload()),
    );
    expect(msg(e1)).toContain('enter a team name');
    const e2 = await reject(
      mock({ tables: { event_categories: team } }).service.create(
        payload({ seats: [seat({ team_name: 'Pune XI', team_size: 3 })] }),
      ),
    );
    expect(msg(e2)).toContain('between 5 and 11');
    const m = mock({
      tables: { event_categories: team },
      rpcs: { create_registration: free },
    });
    await m.service.create(
      payload({ seats: [seat({ team_name: 'Pune XI', team_size: 8 })] }),
    );
    expect(
      m.calls.some(
        (c) =>
          c.table === 'tickets' &&
          c.method === 'update' &&
          JSON.stringify(c.args).includes('Pune XI'),
      ),
    ).toBe(true);
  });
});

describe('group discounts', () => {
  const rule = {
    id: 'r1',
    kind: 'group',
    name: 'Pairs',
    min_seats: 2,
    discount_type: 'percent',
    discount_value: 10,
    member_code: null,
    member_emails: [],
    stacks_with_coupon: false,
    is_active: true,
  };

  it('prices the discount on the server and refuses a stale total', async () => {
    const m = mock({ tables: { event_discount_rules: ok([rule]) } });
    await m.service.create(payload({ seats: [seat(), seat()] }));
    const sent = m.rpcCalls.find((c) => c.name === 'create_registration');
    expect(sent?.args.p).toMatchObject({
      order: { subtotal_inr: 1000, discount_inr: 100, total_inr: 900 },
    });
    const e = await reject(
      m.service.create(
        payload({ seats: [seat(), seat()], expected_total_inr: 1000 }),
      ),
    );
    expect(msg(e)).toContain('PRICE_CHANGED');
  });

  it('refuses a member code no rule has', async () => {
    const m = mock({ tables: { event_discount_rules: ok([rule]) } });
    const e = await reject(m.service.create(payload({ member_code: 'NOPE' })));
    expect(msg(e)).toContain('member code');
  });
});
