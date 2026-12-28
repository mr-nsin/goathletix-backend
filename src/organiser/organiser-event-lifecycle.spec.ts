import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { OrganiserEventLifecycleService } from './organiser-event-lifecycle.service';
import { OrganiserEventsService } from './organiser-events.service';
import {
  addDays,
  dayDiff,
  istToday,
  needsCompletion,
  sameValue,
  withDerivedStatus,
} from './event-lifecycle.logic';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateEventDto } from './dto/event.dto';
import type { SupabaseService } from '../supabase.service';

type Result = { data?: unknown; error?: unknown; count?: number | null };
interface Call {
  table: string;
  method: string;
  args: unknown[];
}

/** Each from() takes the next queued result for that table (default: empty success); every builder call is recorded. */
function harness(queues: Record<string, Result[]>) {
  const calls: Call[] = [];
  /** Once a table's queue runs out it answers with its first result again (an event keeps reading as itself). */
  const first: Record<string, Result | undefined> = {};
  for (const [name, q] of Object.entries(queues)) first[name] = q[0];
  const from = (table: string) => {
    const result = queues[table]?.shift() ??
      (table === 'events' ? first.events : undefined) ?? {
        data: null,
        error: null,
      };
    const builder: Record<string, unknown> = {
      then: (done: (r: Result) => unknown) =>
        Promise.resolve(result).then(done),
    };
    for (const method of [
      'select',
      'insert',
      'update',
      'upsert',
      'delete',
      'eq',
      'neq',
      'gt',
      'in',
      'order',
      'limit',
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
  const supabase = { client: { from } } as unknown as SupabaseService;
  const events = new OrganiserEventsService(supabase);
  const lifecycle = new OrganiserEventLifecycleService(supabase, events);
  const writes = (table: string, method: string) =>
    calls
      .filter((c) => c.table === table && c.method === method)
      .map((c) => c.args[0]);
  return { events, lifecycle, calls, writes };
}

const ok = (data: unknown): Result => ({ data, error: null });
const count = (n: number): Result => ({ data: null, error: null, count: n });
const fail = (code: string, message = 'db'): Result => ({
  data: null,
  error: { code, message },
});

const card = (over: Record<string, unknown> = {}) => ({
  id: 'c1',
  label: '10K',
  price_inr: 800,
  capacity: 100,
  slots_taken: 0,
  ...over,
});
const live = (over: Record<string, unknown> = {}) => ({
  id: 'e1',
  publication_status: 'published',
  status: 'upcoming',
  sport_type: 'running',
  start_date: '2099-01-10',
  end_date: '2099-01-10',
  ticketing_mode: 'platform',
  venue: 'Race Course',
  event_categories: [card()],
  ...over,
});

describe('event lifecycle rules (pure)', () => {
  it('counts days between calendar dates without timezones', () => {
    expect(dayDiff('2027-01-10', '2027-01-12')).toBe(2);
    expect(dayDiff('2027-03-01', '2027-02-28')).toBe(-1);
    expect(addDays('2027-12-31', 1)).toBe('2028-01-01');
  });
  it('reads today in India', () => {
    // 20:00 UTC on the 1st is already the 2nd in India.
    expect(istToday(Date.UTC(2027, 0, 1, 20, 0))).toBe('2027-01-02');
  });
  it('treats an event as completed only after its last day', () => {
    const row = {
      publication_status: 'published',
      status: 'upcoming',
      start_date: '2027-01-10',
      end_date: '2027-01-12',
    };
    expect(needsCompletion(row, '2027-01-12')).toBe(false);
    expect(needsCompletion(row, '2027-01-13')).toBe(true);
    expect(withDerivedStatus(row, '2027-01-13').status).toBe('completed');
    expect(needsCompletion({ ...row, status: 'cancelled' }, '2027-02-01')).toBe(
      false,
    );
    expect(needsCompletion({ ...row, status: 'postponed' }, '2027-02-01')).toBe(
      false,
    );
    expect(
      needsCompletion({ ...row, publication_status: 'draft' }, '2027-02-01'),
    ).toBe(false);
  });
  it('compares empty values and numbers as the same', () => {
    expect(sameValue(null, '')).toBe(true);
    expect(sameValue('10.000', 10)).toBe(true);
    expect(sameValue('a', 'b')).toBe(false);
  });
});

describe('editing a published event', () => {
  it('saves a safe change (venue) and writes an audit row', async () => {
    const h = harness({
      events: [ok(live()), ok(null), ok(live({ venue: 'Stadium' }))],
    });
    await h.events.update('o1', 'e1', { venue: 'Stadium' }, 'u1');
    expect(h.writes('events', 'update')).toContainEqual(
      expect.objectContaining({ venue: 'Stadium' }),
    );
    const audit = h.writes('organizer_audit_log', 'insert')[0] as Record<
      string,
      unknown
    >;
    expect(audit.action).toBe('event.update');
    expect(audit.changes).toMatchObject({
      fields: ['venue'],
      values: { venue: { from: 'Race Course', to: 'Stadium' } },
    });
  });

  it('writes nothing to the audit log when nothing changed', async () => {
    const h = harness({ events: [ok(live()), ok(null), ok(live())] });
    await h.events.update('o1', 'e1', { venue: 'Race Course' }, 'u1');
    expect(h.writes('organizer_audit_log', 'insert')).toHaveLength(0);
  });

  it('refuses another sport with a plain 409 and writes nothing', async () => {
    const h = harness({ events: [ok(live())] });
    await expect(
      h.events.update('o1', 'e1', { sport_type: 'cycling' }, 'u1'),
    ).rejects.toThrow(/sport of a published event cannot be changed/);
    expect(h.writes('events', 'update')).toHaveLength(0);
  });

  it('accepts the same sport and the same date unchanged', async () => {
    const h = harness({ events: [ok(live()), ok(null), ok(live())] });
    await expect(
      h.events.update(
        'o1',
        'e1',
        {
          sport_type: 'running',
          start_date: '2099-01-10',
          end_date: '2099-01-10',
        },
        'u1',
      ),
    ).resolves.toBeDefined();
  });

  it('moves the date only when confirmed, and logs the old and new date', async () => {
    const blocked = harness({ events: [ok(live())] });
    await expect(
      blocked.events.update(
        'o1',
        'e1',
        { start_date: '2099-01-13', end_date: '2099-01-13' },
        'u1',
      ),
    ).rejects.toThrow(/needs your confirmation \(it moves by 3 days\)/);
    expect(blocked.writes('events', 'update')).toHaveLength(0);

    const h = harness({
      events: [ok(live()), ok(null), ok(live({ start_date: '2099-01-13' }))],
    });
    await h.events.update(
      'o1',
      'e1',
      {
        start_date: '2099-01-13',
        end_date: '2099-01-13',
        confirm_date_change: true,
      },
      'u1',
    );
    const audit = h.writes('organizer_audit_log', 'insert')[0] as {
      changes: { values: Record<string, unknown> };
    };
    expect(audit.changes.values.start_date).toEqual({
      from: '2099-01-10',
      to: '2099-01-13',
    });
  });

  it('refuses an end date before the start date', async () => {
    const h = harness({ events: [ok(live())] });
    await expect(
      h.events.update(
        'o1',
        'e1',
        {
          start_date: '2099-01-20',
          end_date: '2099-01-10',
          confirm_date_change: true,
        },
        'u1',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses to edit a cancelled event', async () => {
    const h = harness({ events: [ok(live({ status: 'cancelled' }))] });
    await expect(
      h.events.update('o1', 'e1', { venue: 'X Y' }, 'u1'),
    ).rejects.toThrow(/cancelled event cannot be changed/);
  });

  it('lets capacity go up, but not below the places taken', async () => {
    const taken = live({ event_categories: [card({ slots_taken: 40 })] });
    const low = harness({ events: [ok(taken)] });
    await expect(
      low.events.update(
        'o1',
        'e1',
        {
          categories: [
            { id: 'c1', label: '10K', price_inr: 800, capacity: 30 },
          ],
        },
        'u1',
      ),
    ).rejects.toThrow(/already has 40 places taken/);

    const up = harness({
      events: [ok(taken)],
      event_categories: [ok([{ id: 'c1' }])],
    });
    await up.events.update(
      'o1',
      'e1',
      {
        categories: [{ id: 'c1', label: '10K', price_inr: 800, capacity: 200 }],
      },
      'u1',
    );
    expect(h2(up.writes('event_categories', 'update'))).toContain(200);
  });

  it('refuses a price change once paid tickets exist, and allows it before', async () => {
    const edit = {
      categories: [{ id: 'c1', label: '10K', price_inr: 900, capacity: 100 }],
    };
    const paid = harness({ events: [ok(live())], tickets: [count(3)] });
    await expect(paid.events.update('o1', 'e1', edit, 'u1')).rejects.toThrow(
      /3 paid tickets already exist for "10K" at ₹800/,
    );
    expect(paid.writes('event_categories', 'update')).toHaveLength(0);

    const free = harness({
      events: [ok(live())],
      tickets: [count(0)],
      event_categories: [ok([{ id: 'c1' }])],
    });
    await free.events.update('o1', 'e1', edit, 'u1');
    expect(h2(free.writes('event_categories', 'update'))).toContain(900);
  });

  it('locks who may register on a ticket type that has sales', async () => {
    const h = harness({
      events: [
        ok(live({ event_categories: [card({ slots_taken: 5, min_age: 18 })] })),
      ],
    });
    await expect(
      h.events.update(
        'o1',
        'e1',
        {
          categories: [{ id: 'c1', label: '10K', price_inr: 800, min_age: 12 }],
        },
        'u1',
      ),
    ).rejects.toThrow(/minimum age cannot change/);
  });
});

/** Values of every update payload, flattened, to look for one value. */
const h2 = (payloads: unknown[]) =>
  payloads.flatMap((p) => Object.values(p as Record<string, unknown>));

describe('removing a ticket type (round trip)', () => {
  it('switches off a type without sales and hides it', async () => {
    const h = harness({
      events: [
        ok(
          live({ event_categories: [card(), card({ id: 'c2', label: '5K' })] }),
        ),
        ok(null),
      ],
      tickets: [count(0)],
      event_categories: [ok(null), ok([{ label: '5K', price_inr: 500 }])],
    });
    await h.events.update('o1', 'e1', { removed_category_ids: ['c1'] }, 'u1');
    expect(h.writes('event_categories', 'update')[0]).toEqual({
      is_active: false,
      is_hidden: true,
    });
  });

  it('refuses a type that has registrations, with a clear message', async () => {
    const h = harness({
      events: [
        ok(
          live({ event_categories: [card(), card({ id: 'c2', label: '5K' })] }),
        ),
      ],
      tickets: [count(4)],
    });
    await expect(
      h.events.update('o1', 'e1', { removed_category_ids: ['c1'] }, 'u1'),
    ).rejects.toThrow(
      /"10K" already has 4 registrations, so it cannot be removed/,
    );
    expect(h.writes('event_categories', 'update')).toHaveLength(0);
  });

  it('keeps at least one ticket type on a published event', async () => {
    const h = harness({ events: [ok(live())], tickets: [count(0)] });
    await expect(
      h.events.update('o1', 'e1', { removed_category_ids: ['c1'] }, 'u1'),
    ).rejects.toThrow(/at least one ticket type/);
  });

  it('404s on an id from another event', async () => {
    const h = harness({ events: [ok(live())] });
    await expect(
      h.events.update('o1', 'e1', { removed_category_ids: ['zzz'] }, 'u1'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('hides the type instead when is_active does not exist yet, and says so', async () => {
    const h = harness({
      events: [
        ok(
          live({ event_categories: [card(), card({ id: 'c2', label: '5K' })] }),
        ),
      ],
      tickets: [count(0)],
      event_categories: [fail('42703', 'column "is_active" does not exist')],
    });
    const out = await h.events.update(
      'o1',
      'e1',
      { removed_category_ids: ['c1'] },
      'u1',
    );
    expect(out.unsaved_fields).toContain('ticket_type_removal');
    expect(h.writes('event_categories', 'update')).toContainEqual({
      is_hidden: true,
    });
  });

  it('leaves removed types out of the event the form loads', async () => {
    const h = harness({
      events: [
        ok(
          live({
            event_categories: [
              card(),
              card({ id: 'c2', label: '5K', is_active: false }),
            ],
          }),
        ),
      ],
    });
    const event = await h.events.get('o1', 'e1');
    expect((event.event_categories as unknown[]).length).toBe(1);
  });
});

describe('clearing fields (round trip)', () => {
  it('stores null for a cleared number, time and text', async () => {
    const h = harness({
      events: [ok(live({ publication_status: 'draft' })), ok(null), ok(live())],
    });
    await h.events.update('o1', 'e1', {
      elevation_gain_m: null,
      edition_number: null,
      start_time: '',
      tagline: '',
    });
    const row = h.writes('events', 'update')[0] as Record<string, unknown>;
    expect(row).toMatchObject({
      elevation_gain_m: null,
      edition_number: null,
      start_time: null,
      tagline: null,
    });
  });

  it('stores null capacity (unlimited) and a cleared age on a ticket type', async () => {
    const h = harness({
      events: [ok(live({ publication_status: 'draft' }))],
      event_categories: [ok([{ id: 'c1' }])],
    });
    await h.events.update('o1', 'e1', {
      categories: [
        {
          id: 'c1',
          label: '10K',
          price_inr: 800,
          capacity: null,
          min_age: null,
          start_time: '',
        },
      ],
    });
    expect(h.writes('event_categories', 'update')[0]).toMatchObject({
      capacity: null,
      min_age: null,
      start_time: null,
    });
  });

  it('replaces FAQs, and an empty list clears them', async () => {
    const h = harness({
      events: [ok(live({ publication_status: 'draft' }))],
      event_faqs: [ok([{ id: 'f1' }, { id: 'f2' }])],
    });
    await h.events.update('o1', 'e1', { faqs: [] });
    expect(h.writes('event_faqs', 'delete')).toHaveLength(1);
    expect(h.writes('event_faqs', 'insert')).toHaveLength(0);
  });
});

describe('unpublish, pause, cancel, postpone', () => {
  it('unpublishes to draft only when nobody has registered', async () => {
    const h = harness({
      events: [ok(live()), ok(null), ok(live({ publication_status: 'draft' }))],
      tickets: [count(0)],
    });
    await h.lifecycle.unpublish('o1', 'u1', 'e1');
    expect(h.writes('events', 'update')).toContainEqual({
      publication_status: 'draft',
    });
    expect(
      (h.writes('organizer_audit_log', 'insert')[0] as { action: string })
        .action,
    ).toBe('event.unpublish');
  });

  it('refuses to unpublish with registrations and points to pausing sales', async () => {
    const h = harness({ events: [ok(live())], tickets: [count(2)] });
    await expect(h.lifecycle.unpublish('o1', 'u1', 'e1')).rejects.toThrow(
      /2 people have registered.*Pause sales instead/,
    );
    expect(h.writes('events', 'update')).toHaveLength(0);
  });

  it('pauses sales: status closed and the registration switch off', async () => {
    const h = harness({
      events: [ok(live()), ok(null), ok(live({ status: 'closed' }))],
    });
    await h.lifecycle.pauseSales('o1', 'u1', 'e1');
    expect(h.writes('events', 'update')).toContainEqual({ status: 'closed' });
    expect(h.writes('event_settings', 'upsert')[0]).toMatchObject({
      event_id: 'e1',
      registration_open: false,
    });
  });

  it('cancel needs a reason, sets the status, blocks sales, audits and does not refund', async () => {
    const short = harness({ events: [ok(live())] });
    await expect(
      short.lifecycle.cancel('o1', 'u1', 'e1', { reason: ' ' }),
    ).rejects.toBeInstanceOf(BadRequestException);

    const h = harness({
      events: [ok(live()), ok(null), ok(live({ status: 'cancelled' }))],
      tickets: [count(7)],
    });
    const out = await h.lifecycle.cancel('o1', 'u1', 'e1', {
      reason: 'Heavy rain forecast',
    });
    expect(h.writes('events', 'update')[0]).toMatchObject({
      status: 'cancelled',
      cancel_reason: 'Heavy rain forecast',
    });
    expect(h.writes('event_settings', 'upsert')[0]).toMatchObject({
      registration_open: false,
    });
    expect(out.registrations_affected).toBe(7);
    expect(out.refunds_note).toMatch(/Nothing was refunded automatically/);
    // No ticket or order is touched.
    expect(h.writes('tickets', 'update')).toHaveLength(0);
    expect(h.writes('orders', 'update')).toHaveLength(0);
    const audit = h.writes('organizer_audit_log', 'insert')[0] as {
      action: string;
      changes: { reason: string };
    };
    expect(audit.action).toBe('event.cancel');
    expect(audit.changes.reason).toBe('Heavy rain forecast');
  });

  it('cancel still works before the pending SQL is applied, and says what was not stored', async () => {
    const h = harness({
      events: [
        ok(live()),
        fail(
          '42703',
          'column "cancel_reason" of relation "events" does not exist',
        ),
        ok(null),
        ok(live({ status: 'cancelled' })),
      ],
      tickets: [count(0)],
    });
    const out = await h.lifecycle.cancel('o1', 'u1', 'e1', {
      reason: 'Venue unavailable',
    });
    expect(h.writes('events', 'update')[1]).toEqual({ status: 'cancelled' });
    expect(out.unsaved_fields).toEqual(
      expect.arrayContaining(['cancel_reason', 'cancelled_at']),
    );
  });

  it('refuses to cancel twice', async () => {
    const h = harness({ events: [ok(live({ status: 'cancelled' }))] });
    await expect(
      h.lifecycle.cancel('o1', 'u1', 'e1', { reason: 'Again please' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('postpones: new dates as strings, end shifted by the same length, sales off by default', async () => {
    const h = harness({
      events: [
        ok(live({ start_date: '2099-01-10', end_date: '2099-01-12' })),
        ok(null),
        ok(live({ status: 'postponed' })),
      ],
    });
    await h.lifecycle.postpone('o1', 'u1', 'e1', {
      new_start_date: '2099-03-01',
    });
    expect(h.writes('events', 'update')[0]).toMatchObject({
      status: 'postponed',
      start_date: '2099-03-01',
      end_date: '2099-03-03',
      original_start_date: '2099-01-10',
      sales_open_when_postponed: false,
    });
    expect(h.writes('event_settings', 'upsert')[0]).toMatchObject({
      registration_open: false,
    });
    const audit = h.writes('organizer_audit_log', 'insert')[0] as {
      changes: { from: unknown; to: unknown };
    };
    expect(audit.changes.from).toEqual({
      start_date: '2099-01-10',
      end_date: '2099-01-12',
    });
  });

  it('postpone can keep sales open, and refuses a date in the past', async () => {
    const h = harness({ events: [ok(live()), ok(null), ok(live())] });
    await h.lifecycle.postpone('o1', 'u1', 'e1', {
      new_start_date: '2099-05-01',
      keep_sales_open: true,
    });
    expect(h.writes('event_settings', 'upsert')[0]).toMatchObject({
      registration_open: true,
    });

    const past = harness({ events: [ok(live())] });
    await expect(
      past.lifecycle.postpone('o1', 'u1', 'e1', {
        new_start_date: '2001-01-01',
      }),
    ).rejects.toThrow(/cannot be in the past/);
  });

  it('resume reopens a paused event but not a cancelled one', async () => {
    const h = harness({
      events: [ok(live({ status: 'closed' })), ok(null), ok(live())],
    });
    await h.lifecycle.resumeSales('o1', 'u1', 'e1');
    expect(h.writes('events', 'update')).toContainEqual({ status: 'upcoming' });
    expect(h.writes('event_settings', 'upsert')[0]).toMatchObject({
      registration_open: true,
    });

    const c = harness({ events: [ok(live({ status: 'cancelled' }))] });
    await expect(
      c.lifecycle.resumeSales('o1', 'u1', 'e1'),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('duplicate and delete', () => {
  it('copies fields, ticket types, early-bird prices and FAQs into a new draft', async () => {
    const source = {
      event_name: 'Pune Monsoon 10K',
      sport_type: 'running',
      venue: 'Race Course',
      courses: [{ name: '10K loop' }],
      event_categories: [
        {
          label: '10K',
          price_inr: 800,
          capacity: 100,
          slots_taken: 60,
          is_active: true,
          sort_order: 0,
          event_price_tiers: [
            {
              label: 'Early bird',
              price_inr: 600,
              valid_from: null,
              valid_until: '2099-01-01',
            },
          ],
        },
        {
          label: 'Old',
          price_inr: 1,
          is_active: false,
          sort_order: 1,
          event_price_tiers: [],
        },
      ],
      event_faqs: [{ question: 'Q?', answer: 'A.', sort_order: 0 }],
    };
    const h = harness({
      events: [ok(source), ok({ id: 'new1' })],
      event_categories: [ok([{ id: 'nc1', label: '10K' }])],
    });
    const out = await h.lifecycle.duplicate('o1', 'u1', 'e1');
    expect(out.id).toBe('new1');
    const row = h.writes('events', 'insert')[0] as Record<string, unknown>;
    expect(row).toMatchObject({
      event_name: 'Pune Monsoon 10K (copy)',
      publication_status: 'draft',
      status: 'upcoming',
      organizer_id: 'o1',
      venue: 'Race Course',
    });
    expect(row.slug).not.toBe(undefined);
    expect(row).not.toHaveProperty('id');
    expect(row).not.toHaveProperty('event_categories');
    expect(row.courses).toEqual([{ name: '10K loop' }]);
    expect(
      h.calls
        .filter((c) => c.table === 'events' && c.method === 'select')
        .map((c) => String(c.args[0]))
        .join(),
    ).toContain('courses');
    const cards = h.writes('event_categories', 'insert')[0] as Record<
      string,
      unknown
    >[];
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      label: '10K',
      event_id: 'new1',
      slots_taken: 0,
    });
    expect(h.writes('event_price_tiers', 'insert')[0]).toEqual([
      expect.objectContaining({ category_id: 'nc1', price_inr: 600 }),
    ]);
    expect(h.writes('event_faqs', 'insert')[0]).toEqual([
      expect.objectContaining({ event_id: 'new1', question: 'Q?' }),
    ]);
    // No registrations are copied.
    expect(h.writes('tickets', 'insert')).toHaveLength(0);
    expect(h.writes('orders', 'insert')).toHaveLength(0);
  });

  it('removes the half-made copy when its ticket types are rejected', async () => {
    const h = harness({
      events: [
        ok(live()),
        ok({
          event_name: 'A',
          event_categories: [{ label: 'x', price_inr: 1 }],
          event_faqs: [],
        }),
        ok({ id: 'new1' }),
      ],
      event_categories: [fail('23514')],
    });
    await expect(h.lifecycle.duplicate('o1', 'u1', 'e1')).rejects.toBeDefined();
    expect(h.writes('events', 'delete')).toHaveLength(1);
  });

  it('deletes only a draft with no registrations (archives it)', async () => {
    const draft = live({ publication_status: 'draft' });
    const h = harness({ events: [ok(draft), ok(null)], tickets: [count(0)] });
    await expect(h.lifecycle.remove('o1', 'u1', 'e1')).resolves.toEqual({
      id: 'e1',
      deleted: true,
    });
    expect(h.writes('events', 'update')).toContainEqual({
      publication_status: 'archived',
      deleted_at: expect.any(String) as string,
    });
    expect(h.writes('events', 'delete')).toHaveLength(0);

    const pub = harness({ events: [ok(live())] });
    await expect(pub.lifecycle.remove('o1', 'u1', 'e1')).rejects.toThrow(
      /Only a draft can be deleted/,
    );

    const sold = harness({ events: [ok(draft)], tickets: [count(1)] });
    await expect(sold.lifecycle.remove('o1', 'u1', 'e1')).rejects.toThrow(
      /already has registrations/,
    );
  });
});

describe('auto-complete after the end date', () => {
  it('shows a past event as completed and marks it in the database', async () => {
    const past = live({ start_date: '2001-01-10', end_date: '2001-01-11' });
    const h = harness({ events: [ok([past]), ok(null)] });
    const list = await h.events.list('o1');
    expect(list[0].status).toBe('completed');
    expect(h.writes('events', 'update')).toContainEqual({
      status: 'completed',
    });
  });

  it('leaves a future, cancelled or draft event alone', async () => {
    const h = harness({
      events: [
        ok([
          live(),
          live({
            id: 'e2',
            status: 'cancelled',
            start_date: '2001-01-10',
            end_date: '2001-01-10',
          }),
          live({
            id: 'e3',
            publication_status: 'draft',
            start_date: '2001-01-10',
            end_date: '2001-01-10',
          }),
        ]),
      ],
    });
    const list = await h.events.list('o1');
    expect(list.map((e) => e.status)).toEqual([
      'upcoming',
      'cancelled',
      'upcoming',
    ]);
    expect(h.writes('events', 'update')).toHaveLength(0);
  });

  it('get derives completed too', async () => {
    const h = harness({
      events: [
        ok(live({ start_date: '2001-01-10', end_date: '2001-01-10' })),
        ok(null),
      ],
    });
    expect((await h.events.get('o1', 'e1')).status).toBe('completed');
  });
});

describe('DTO contract for clearing', () => {
  const errors = async (body: Record<string, unknown>) =>
    (await validate(plainToInstance(UpdateEventDto, body))).map(
      (e) => e.property,
    );

  it('accepts null for optional numbers and an empty time, and keeps required fields strict', async () => {
    expect(
      await errors({
        elevation_gain_m: null,
        edition_number: null,
        start_time: '',
        categories: [
          {
            label: '10K',
            price_inr: 800,
            capacity: null,
            min_age: null,
            start_time: '',
          },
        ],
      }),
    ).toEqual([]);
    expect(await errors({ event_name: null })).toContain('event_name');
    expect(await errors({ start_date: null })).toContain('start_date');
  });

  it('rejects an unknown id in removed_category_ids', async () => {
    expect(await errors({ removed_category_ids: ['not-a-uuid'] })).toContain(
      'removed_category_ids',
    );
  });
});
