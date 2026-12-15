import { BadRequestException, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { SupabaseService } from '../../supabase.service';
import { CreateWaiverDto, RecordSignatureDto } from './dto/waiver.dto';
import { WaiversService, mergeWaiverText } from './waivers.service';

type Result = { data: unknown; error: unknown };
type Call = { table: string; method: string; args: unknown[] };

/** Each from() takes the next queued result; every builder call is recorded. */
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
      'delete',
      'eq',
      'in',
      'is',
      'or',
      'order',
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
    calls.push({ table: 'rpc', method: name, args: [args] });
    return Promise.resolve(results.shift() ?? { data: null, error: null });
  };
  const supabase = { client: { from, rpc } } as unknown as SupabaseService;
  const argsOf = (table: string, method: string) =>
    calls
      .filter((c) => c.table === table && c.method === method)
      .map((c) => c.args);
  return { supabase, argsOf };
}

const ok = (data: unknown): Result => ({ data, error: null });
const ORG = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const WAIVER = '33333333-3333-4333-8333-333333333333';
const EVENT = '44444444-4444-4444-8444-444444444444';
const TICKET = '55555555-5555-4555-8555-555555555555';
const BODY = 'I accept the risks of taking part in {event}, {name}.';

const waiver = (over: Record<string, unknown> = {}) => ({
  id: WAIVER,
  body: BODY,
  guardian_body: null,
  is_required: true,
  has_minor_clause: false,
  applies_to_all_events: true,
  is_active: true,
  version: 2,
  ...over,
});

describe('waiver DTOs', () => {
  it('rejects a short name and body', async () => {
    const dto = plainToInstance(CreateWaiverDto, { name: 'ab', body: 'short' });
    const errors = await validate(dto, { whitelist: true });
    expect(errors.map((e) => e.property).sort()).toEqual(['body', 'name']);
  });

  it('rejects a non-uuid event id', async () => {
    const dto = plainToInstance(CreateWaiverDto, {
      name: 'Standard waiver',
      body: BODY,
      eventIds: ['nope'],
    });
    expect((await validate(dto)).map((e) => e.property)).toEqual(['eventIds']);
  });

  it('requires a signer name for an offline signature', async () => {
    const errors = await validate(plainToInstance(RecordSignatureDto, {}));
    expect(errors.map((e) => e.property)).toEqual(['signerName']);
  });
});

describe('mergeWaiverText', () => {
  it('fills known fields only', () => {
    expect(
      mergeWaiverText('{name} at {event} {team}', { name: 'A', event: 'B' }),
    ).toBe('A at B {team}');
  });
});

describe('WaiversService', () => {
  it('rejects a minor clause without a guardian text', async () => {
    const { supabase } = supabaseWith();
    const service = new WaiversService(supabase);
    await expect(
      service.create(ORG, USER, {
        name: 'Standard waiver',
        body: BODY,
        hasMinorClause: true,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("404s when the waiver is not this organiser's", async () => {
    const { supabase, argsOf } = supabaseWith(ok(null));
    const service = new WaiversService(supabase);
    await expect(
      service.update(ORG, USER, WAIVER, { name: 'New name' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(argsOf('waivers', 'eq')).toEqual([
      ['id', WAIVER],
      ['organizer_id', ORG],
    ]);
  });

  it("404s on coverage for another organiser's event", async () => {
    const { supabase, argsOf } = supabaseWith(ok(null));
    const service = new WaiversService(supabase);
    await expect(service.coverage(ORG, EVENT)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(argsOf('rpc', 'waiver_coverage')).toEqual([]);
  });

  it("404s when a ticket's event is not the organiser's", async () => {
    const { supabase, argsOf } = supabaseWith(
      ok(waiver()),
      ok({
        id: TICKET,
        event_id: EVENT,
        participant_id: 'p',
        status: 'confirmed',
      }),
      ok(null),
    );
    const service = new WaiversService(supabase);
    await expect(
      service.recordOffline(ORG, USER, TICKET, WAIVER, {
        signerName: 'Asha Rao',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(argsOf('waiver_signatures', 'insert')).toEqual([]);
  });

  it('creates an all-events waiver and audits it', async () => {
    const { supabase, argsOf } = supabaseWith(
      ok({ id: WAIVER }),
      ok(null),
      ok(waiver()),
    );
    const service = new WaiversService(supabase);
    const created = await service.create(ORG, USER, {
      name: 'Standard waiver',
      body: BODY,
    });
    expect(created.id).toBe(WAIVER);
    const [row] = argsOf('waivers', 'insert')[0] as [Record<string, unknown>];
    expect(row).toMatchObject({ organizer_id: ORG, created_by: USER });
    const [audit] = argsOf('organizer_audit_log', 'insert')[0] as [
      Record<string, unknown>,
    ];
    expect(audit.action).toBe('waiver.create');
    expect(JSON.stringify(audit)).not.toContain('accept the risks');
  });

  it('records an offline signature with a server-side hash', async () => {
    const { supabase, argsOf } = supabaseWith(
      ok(waiver()),
      ok({
        id: TICKET,
        event_id: EVENT,
        participant_id: 'p1',
        status: 'confirmed',
      }),
      ok({
        id: EVENT,
        event_name: 'City 10K',
        city: 'Pune',
        start_date: '2027-01-10',
      }),
      ok({ id: 'sig1', signed_at: '2026-12-15T00:00:00Z' }),
      ok(null),
      ok(null),
    );
    const service = new WaiversService(supabase);
    const result = await service.recordOffline(ORG, USER, TICKET, WAIVER, {
      signerName: 'Asha Rao',
    });
    expect(result.id).toBe('sig1');
    const [row] = argsOf('waiver_signatures', 'insert')[0] as [
      Record<string, unknown>,
    ];
    expect(row).toMatchObject({
      method: 'offline',
      waiver_version: 2,
      recorded_by: USER,
      signed_as: 'participant',
    });
    expect(row.body_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(argsOf('tickets', 'update')).toHaveLength(1);
  });
});
