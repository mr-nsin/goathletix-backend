import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { SupabaseService } from '../../supabase.service';
import {
  CreateTicketTypeDto,
  UpdateTicketTypeDto,
} from './dto/ticket-type.dto';
import { TicketTypesService } from './ticket-types.service';

type Result = { data: unknown; error: unknown; count?: number };
type Call = { table: string; method: string; args: unknown[] };

function supabaseWith(...results: Result[]) {
  const calls: Call[] = [];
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
      'gt',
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
  const argsOf = (table: string, method: string) =>
    calls
      .filter((c) => c.table === table && c.method === method)
      .map((c) => c.args);
  return { supabase, argsOf };
}

const ok = (data: unknown, count?: number): Result => ({
  data,
  error: null,
  count,
});
const ORG = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const EVENT = '44444444-4444-4444-8444-444444444444';
const TYPE = '55555555-5555-4555-8555-555555555555';
const EVENT_OK = ok({ id: EVENT });
const type = (over: Record<string, unknown> = {}) => ({
  id: TYPE,
  event_id: EVENT,
  label: '10K',
  price_inr: 500,
  capacity: 100,
  slots_taken: 40,
  sales_start_at: null,
  sales_end_at: null,
  is_active: true,
  ...over,
});

describe('TicketTypesService', () => {
  it("list: 404 when the event is not this organiser's", async () => {
    const { supabase } = supabaseWith(ok(null));
    await expect(
      new TicketTypesService(supabase).list(ORG, EVENT),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('list: returns the types', async () => {
    const { supabase, argsOf } = supabaseWith(EVENT_OK, ok([type()]));
    const out = await new TicketTypesService(supabase).list(ORG, EVENT);
    expect(out.data).toHaveLength(1);
    expect(argsOf('events', 'eq')).toContainEqual(['organizer_id', ORG]);
  });

  it('create: inserts, appends sort order and audits', async () => {
    const { supabase, argsOf } = supabaseWith(
      EVENT_OK,
      ok([{ sort_order: 2 }]),
      ok(type()),
      ok(null),
    );
    await new TicketTypesService(supabase).create(ORG, USER, EVENT, {
      name: '10K',
      priceInr: 500,
      capacity: 100,
    });
    expect(argsOf('event_categories', 'insert')[0][0]).toMatchObject({
      event_id: EVENT,
      label: '10K',
      sort_order: 3,
      slots_taken: 0,
    });
    expect(argsOf('organizer_audit_log', 'insert')[0][0]).toMatchObject({
      action: 'ticket_type.create',
    });
  });

  it('create: 404 on a foreign event, 400 on a backwards sale window', async () => {
    const a = supabaseWith(ok(null));
    await expect(
      new TicketTypesService(a.supabase).create(ORG, USER, EVENT, {
        name: 'x',
        priceInr: 1,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    const b = supabaseWith(EVENT_OK);
    await expect(
      new TicketTypesService(b.supabase).create(ORG, USER, EVENT, {
        name: 'x',
        priceInr: 1,
        salesStartAt: '2026-02-01T00:00:00Z',
        salesEndAt: '2026-01-01T00:00:00Z',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('create: duplicate name is a 409', async () => {
    const { supabase } = supabaseWith(EVENT_OK, ok([]), {
      data: null,
      error: { code: '23505', message: 'dup' },
    });
    await expect(
      new TicketTypesService(supabase).create(ORG, USER, EVENT, {
        name: '10K',
        priceInr: 1,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('update: 404 when the type is not on this event', async () => {
    const { supabase } = supabaseWith(EVENT_OK, ok(null));
    await expect(
      new TicketTypesService(supabase).update(ORG, USER, EVENT, TYPE, {
        name: 'y',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('update: refuses capacity below slots taken', async () => {
    const { supabase, argsOf } = supabaseWith(
      EVENT_OK,
      ok(type()),
      ok(null, 45),
    );
    await expect(
      new TicketTypesService(supabase).update(ORG, USER, EVENT, TYPE, {
        capacity: 44,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(argsOf('event_categories', 'update')).toHaveLength(0);
  });

  it('update: lowers capacity to exactly the slots taken and audits', async () => {
    const { supabase, argsOf } = supabaseWith(
      EVENT_OK,
      ok(type()),
      ok(null, 40),
      ok(type({ capacity: 40 })),
      ok(null),
    );
    await new TicketTypesService(supabase).update(ORG, USER, EVENT, TYPE, {
      capacity: 40,
    });
    expect(argsOf('event_categories', 'update')[0][0]).toEqual({
      capacity: 40,
    });
    expect(argsOf('organizer_audit_log', 'insert')[0][0]).toMatchObject({
      action: 'ticket_type.update',
      changes: { capacity: { from: 100, to: 40 } },
    });
  });

  it('update: refuses a price change when paid tickets exist', async () => {
    const { supabase, argsOf } = supabaseWith(
      EVENT_OK,
      ok(type()),
      ok(null, 3),
    );
    await expect(
      new TicketTypesService(supabase).update(ORG, USER, EVENT, TYPE, {
        priceInr: 600,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(argsOf('event_categories', 'update')).toHaveLength(0);
  });

  it('update: allows it with allowPriceChange and a reason, and audits the reason', async () => {
    const { supabase, argsOf } = supabaseWith(
      EVENT_OK,
      ok(type()),
      ok(null, 3),
      ok(type({ price_inr: 600 })),
      ok(null),
    );
    await new TicketTypesService(supabase).update(ORG, USER, EVENT, TYPE, {
      priceInr: 600,
      allowPriceChange: true,
      reason: 'Venue cost rise',
    });
    expect(argsOf('event_categories', 'update')[0][0]).toEqual({
      price_inr: 600,
    });
    expect(argsOf('organizer_audit_log', 'insert')[0][0]).toMatchObject({
      changes: {
        price_inr: { from: 500, to: 600 },
        price_change_reason: 'Venue cost rise',
      },
    });
  });

  it('update: allowPriceChange without a reason is still refused', async () => {
    const { supabase } = supabaseWith(EVENT_OK, ok(type()), ok(null, 1));
    await expect(
      new TicketTypesService(supabase).update(ORG, USER, EVENT, TYPE, {
        priceInr: 600,
        allowPriceChange: true,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('update: free price change with no paid tickets; deactivate via isActive; no-op skips write', async () => {
    const a = supabaseWith(
      EVENT_OK,
      ok(type()),
      ok(null, 0),
      ok(type()),
      ok(null),
    );
    await new TicketTypesService(a.supabase).update(ORG, USER, EVENT, TYPE, {
      priceInr: 700,
      isActive: false,
    });
    expect(a.argsOf('event_categories', 'update')[0][0]).toEqual({
      price_inr: 700,
      is_active: false,
    });
    const b = supabaseWith(EVENT_OK, ok(type()));
    await new TicketTypesService(b.supabase).update(ORG, USER, EVENT, TYPE, {
      name: '10K',
    });
    expect(b.argsOf('event_categories', 'update')).toHaveLength(0);
  });

  it('update: sale window is checked against the stored other end', async () => {
    const { supabase } = supabaseWith(
      EVENT_OK,
      ok(type({ sales_start_at: '2026-03-01T00:00:00Z' })),
    );
    await expect(
      new TicketTypesService(supabase).update(ORG, USER, EVENT, TYPE, {
        salesEndAt: '2026-02-01T00:00:00Z',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('DTO validation: whitelist-relevant fields and bounds', async () => {
    const bad = plainToInstance(CreateTicketTypeDto, {
      name: '',
      priceInr: -1,
      capacity: 0,
    });
    expect((await validate(bad)).map((e) => e.property).sort()).toEqual([
      'capacity',
      'name',
      'priceInr',
    ]);
    const badPatch = plainToInstance(UpdateTicketTypeDto, {
      priceInr: '5.5',
      isActive: 'yes',
      reason: 'no',
      salesEndAt: 'soon',
    });
    expect((await validate(badPatch)).map((e) => e.property).sort()).toEqual([
      'isActive',
      'priceInr',
      'reason',
      'salesEndAt',
    ]);
    expect(
      await validate(
        plainToInstance(UpdateTicketTypeDto, {
          priceInr: '500',
          capacity: '10',
        }),
      ),
    ).toHaveLength(0);
  });
});
