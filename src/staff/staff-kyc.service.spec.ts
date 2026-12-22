import {
  ConflictException,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import type { SupabaseService } from '../supabase.service';
import { StaffKycController } from './staff-kyc.controller';
import { StaffKycService } from './staff-kyc.service';

type Result = { data: unknown; error: unknown };
const ok = (data: unknown): Result => ({ data, error: null });

const PAN = 'ABCDE1234F';
/** First result of a reveal: the dual-control table probe says the migration is not applied. */
const NO_TABLE: Result = { data: null, error: { code: 'PGRST205' } };
const ORG = '33333333-3333-4333-8333-333333333333';
const ACTOR = '11111111-1111-4111-8111-111111111111';

function supabaseWith(results: Result[], rpcResult: Result = ok(PAN)) {
  const calls: { table: string; method: string; args: unknown[] }[] = [];
  const from = (table: string) => {
    const result = results.shift() ?? ok(null);
    const builder: Record<string, unknown> = {
      then: (done: (r: Result) => unknown) =>
        Promise.resolve(result).then(done),
    };
    for (const m of [
      'select',
      'insert',
      'update',
      'eq',
      'in',
      'order',
      'range',
      'maybeSingle',
      'limit',
      'is',
      'single',
    ]) {
      builder[m] = (...args: unknown[]) => {
        calls.push({ table, method: m, args });
        return builder;
      };
    }
    return builder;
  };
  const rpc = jest.fn(() => Promise.resolve(rpcResult));
  return {
    supabase: { client: { from, rpc } } as unknown as SupabaseService,
    calls,
    rpc,
  };
}

describe('StaffKycService', () => {
  let logged: string[];
  beforeEach(() => {
    logged = [];
    for (const m of ['log', 'error', 'warn', 'debug', 'verbose'] as const) {
      jest
        .spyOn(Logger.prototype, m)
        .mockImplementation((msg: unknown) => void logged.push(String(msg)));
    }
  });
  afterEach(() => jest.restoreAllMocks());

  it('approve refuses unless the KYC is submitted', async () => {
    const { supabase, calls } = supabaseWith([ok({ kyc_status: 'verified' })]);
    await expect(
      new StaffKycService(supabase).approve(ORG, ACTOR),
    ).rejects.toThrow(ConflictException);
    expect(calls.some((c) => c.method === 'update')).toBe(false);
  });

  it('approve sets status, reviewer and verified_at together, and audits', async () => {
    const { supabase, calls } = supabaseWith([
      ok({ kyc_status: 'submitted' }),
      ok([{ organizer_id: ORG }]),
      ok(null),
    ]);
    const out = await new StaffKycService(supabase).approve(ORG, ACTOR);
    expect(out).toEqual({ organizer_id: ORG, kyc_status: 'verified' });
    const update = calls.find((c) => c.method === 'update')!.args[0] as Record<
      string,
      unknown
    >;
    expect(update.kyc_status).toBe('verified');
    expect(update.kyc_reviewed_by).toBe(ACTOR);
    expect(update.kyc_verified_at).toEqual(expect.any(String));
    const audit = calls.find((c) => c.table === 'organizer_audit_log');
    expect(audit).toBeDefined();
  });

  it('reject stores the note, clears verified_at', async () => {
    const { supabase, calls } = supabaseWith([
      ok({ kyc_status: 'submitted' }),
      ok([{ organizer_id: ORG }]),
      ok(null),
    ]);
    await new StaffKycService(supabase).reject(ORG, ACTOR, 'blurry document');
    const update = calls.find((c) => c.method === 'update')!.args[0] as Record<
      string,
      unknown
    >;
    expect(update).toMatchObject({
      kyc_status: 'rejected',
      kyc_reviewed_by: ACTOR,
      kyc_verified_at: null,
      kyc_notes: 'blurry document',
    });
  });

  it('PAN never reaches logs, audit rows or errors', async () => {
    const good = supabaseWith([NO_TABLE]);
    const res = await new StaffKycService(good.supabase).revealPan(ORG, ACTOR, {
      reason: 'kyc_review',
    });
    expect(res.pan).toBe(PAN);
    expect(good.rpc).toHaveBeenCalledWith('get_organizer_pan', {
      p_organizer: ORG,
      p_actor: ACTOR,
      p_reason: 'kyc_review',
    });
    // no table write from here (only the table probe): the RPC audits itself
    expect(
      good.calls.filter((c) => c.method !== 'select' && c.method !== 'limit'),
    ).toHaveLength(0);
    expect(logged.join(' ')).not.toContain(PAN);

    const bad = supabaseWith([NO_TABLE], {
      data: null,
      error: { code: 'XX', message: `boom ${PAN}` },
    });
    const err = await new StaffKycService(bad.supabase)
      .revealPan(ORG, ACTOR, { reason: 'support' })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(InternalServerErrorException);
    expect(JSON.stringify((err as Error).message)).not.toContain(PAN);
    expect(logged.join(' ')).not.toContain(PAN);
  });

  it('requestMoreInfo flips status to needs_more_info, stores fields and note, and audits', async () => {
    const { supabase, calls } = supabaseWith([
      ok({ kyc_status: 'submitted' }),
      ok([{ organizer_id: ORG }]),
      ok(null),
    ]);
    const out = await new StaffKycService(supabase).requestMoreInfo(
      ORG,
      ACTOR,
      {
        fields: ['pan', 'bank', 'pan'],
        note: 'PAN is blurry, bank wrong IFSC',
      },
    );
    expect(out).toEqual({
      organizer_id: ORG,
      kyc_status: 'needs_more_info',
      fields: ['pan', 'bank'],
    });
    const update = calls.find((c) => c.method === 'update')!.args[0] as Record<
      string,
      unknown
    >;
    expect(update).toMatchObject({
      kyc_status: 'needs_more_info',
      kyc_reviewed_by: ACTOR,
      kyc_notes: 'PAN is blurry, bank wrong IFSC',
      kyc_requested_fields: ['pan', 'bank'],
    });
    expect(calls.find((c) => c.table === 'organizer_audit_log')).toBeDefined();
  });

  it('requestMoreInfo refuses unless the KYC is submitted', async () => {
    const { supabase } = supabaseWith([ok({ kyc_status: 'verified' })]);
    await expect(
      new StaffKycService(supabase).requestMoreInfo(ORG, ACTOR, {
        fields: ['pan'],
        note: 'xxx',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('requestMoreInfo falls back without kyc_requested_fields when the column is missing', async () => {
    const { supabase, calls } = supabaseWith([
      ok({ kyc_status: 'submitted' }),
      {
        data: null,
        error: {
          code: '42703',
          message: 'column "kyc_requested_fields" does not exist',
        },
      },
      ok([{ organizer_id: ORG }]),
      ok(null),
    ]);
    const out = await new StaffKycService(supabase).requestMoreInfo(
      ORG,
      ACTOR,
      { fields: ['pan'], note: 'bad scan' },
    );
    expect(out.kyc_status).toBe('needs_more_info');
    const updates = calls
      .filter((c) => c.method === 'update')
      .map((c) => c.args[0] as Record<string, unknown>);
    expect(updates).toHaveLength(2);
    expect('kyc_requested_fields' in updates[1]).toBe(false);
  });

  it('reveal endpoint sets Cache-Control: no-store', async () => {
    const { supabase } = supabaseWith([NO_TABLE]);
    const controller = new StaffKycController(new StaffKycService(supabase));
    const res = { setHeader: jest.fn() };
    await controller.reveal(
      ORG,
      { id: ACTOR, email: null, phone: null },
      { reason: 'payout' },
      res as never,
    );
    expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
  });
});
