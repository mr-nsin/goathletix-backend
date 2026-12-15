import {
  ForbiddenException,
  InternalServerErrorException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { SupabaseService } from '../../supabase.service';
import { SetBankDto, SetPanDto } from './dto/verification.dto';
import { VerificationService } from './verification.service';

type Result = { data: unknown; error: unknown };
type Call = { table: string; method: string; args: unknown[] };

const PAN = 'ABCDE1234F';
const ACCOUNT = '123456789012';

/** Each from() takes the next queued result; rpc() has its own result. Every call is recorded. */
function supabaseWith(results: Result[], rpcResult: Result = ok(null)) {
  const calls: Call[] = [];
  const from = (table: string) => {
    const result = results.shift() ?? ok(null);
    const builder: Record<string, unknown> = {
      then: (done: (r: Result) => unknown) =>
        Promise.resolve(result).then(done),
    };
    for (const method of [
      'select',
      'insert',
      'update',
      'upsert',
      'eq',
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
    return Promise.resolve(rpcResult);
  };
  return {
    supabase: { client: { from, rpc } } as unknown as SupabaseService,
    calls,
  };
}

const ok = (data: unknown): Result => ({ data, error: null });

const priv = {
  legal_name: 'Asha Rao',
  business_type: 'individual',
  gstin: null,
  gst_legal_name: null,
  pan_last4: '234F',
  registered_address: { line1: 'x' },
  kyc_status: 'not_started',
  kyc_verified_at: null,
  lite_verified_at: null,
};
const bank = {
  account_holder: 'Asha Rao',
  bank_name: 'HDFC',
  ifsc: 'HDFC0001234',
  account_last4: '9012',
  upi_id: null,
  verification_status: 'unverified',
  verified_at: null,
};
const details = {
  declared_org_type: 'individual',
  event_types: [],
  events_organised: 2,
  events_per_year: 3,
  registration_number: null,
  signatory_name: null,
  signatory_designation: null,
};

const ORG = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';

describe('VerificationService', () => {
  it('returns only the last four of the PAN and the account, never the full values', async () => {
    const { supabase, calls } = supabaseWith([ok(priv), ok(bank), ok(details)]);
    const result = await new VerificationService(supabase).get(ORG);
    const text = JSON.stringify(result);
    expect(result.pan).toEqual({ onFile: true, last4: '234F' });
    expect(result.bank?.accountLast4).toBe('9012');
    expect(result.readyToSubmit).toBe(true);
    expect(text).not.toContain(PAN);
    expect(text).not.toContain(ACCOUNT);
    // The sensitive columns are never even selected.
    const selected = calls
      .filter((c) => c.method === 'select')
      .map((c) => String(c.args[0]));
    expect(selected.join(' ')).not.toMatch(/\bpan\b|pan_secret_id/);
  });

  it('sends the PAN only to the set_organizer_pan RPC and keeps it out of the response and audit row', async () => {
    const { supabase, calls } = supabaseWith([ok(null), ok(null), ok(null)]);
    const dto = Object.assign(new SetPanDto(), {
      pan: PAN,
      legalName: 'Asha Rao',
    });
    const result = await new VerificationService(supabase).setPan(
      ORG,
      USER,
      dto,
    );
    expect(result).toEqual({ saved: true, panLast4: '234F' });
    expect(JSON.stringify(result)).not.toContain(PAN);
    const rpc = calls.find((c) => c.method === 'set_organizer_pan');
    expect(rpc?.args[0]).toEqual({ p_organizer: ORG, p_pan: PAN });
    const audit = calls.filter((c) => c.table === 'organizer_audit_log');
    expect(audit.some((c) => c.method === 'insert')).toBe(true);
    expect(JSON.stringify(audit)).not.toContain(PAN);
    const others = calls.filter(
      (c) => c.table !== 'rpc' && c.method !== 'set_organizer_pan',
    );
    expect(JSON.stringify(others)).not.toContain(PAN);
  });

  it('does not leak the PAN when the database fails', async () => {
    const { supabase } = supabaseWith([ok(null)], {
      data: null,
      error: { code: 'P0001', message: `bad ${PAN}` },
    });
    const dto = Object.assign(new SetPanDto(), { pan: PAN });
    const error: unknown = await new VerificationService(supabase)
      .setPan(ORG, USER, dto)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(InternalServerErrorException);
    expect(JSON.stringify(error)).not.toContain(PAN);
    expect((error as Error).message).not.toContain(PAN);
  });

  it('stores only the last four digits of the account number', async () => {
    const { supabase, calls } = supabaseWith([ok(null), ok(null), ok(null)]);
    const dto = Object.assign(new SetBankDto(), {
      accountHolder: 'Asha Rao',
      bankName: 'HDFC',
      ifsc: 'HDFC0001234',
      accountNumber: ACCOUNT,
    });
    const result = await new VerificationService(supabase).setBank(
      ORG,
      USER,
      dto,
    );
    expect(result.accountLast4).toBe('9012');
    expect(JSON.stringify(calls)).not.toContain(ACCOUNT);
    expect(JSON.stringify(result)).not.toContain(ACCOUNT);
  });

  it('refuses to submit when a section is missing', async () => {
    const { supabase } = supabaseWith([
      ok({ role: 'owner' }),
      ok({ ...priv, pan_last4: null }),
      ok(bank),
      ok(details),
    ]);
    await expect(
      new VerificationService(supabase).submit(ORG, USER),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('lets only the owner submit', async () => {
    const { supabase } = supabaseWith([ok({ role: 'admin' })]);
    await expect(
      new VerificationService(supabase).submit(ORG, USER),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('marks KYC submitted for an owner with complete sections', async () => {
    const { supabase, calls } = supabaseWith([
      ok({ role: 'owner' }),
      ok(priv),
      ok(bank),
      ok(details),
      ok(null),
      ok(null),
    ]);
    const result = await new VerificationService(supabase).submit(ORG, USER);
    expect(result).toEqual({ kycStatus: 'submitted' });
    const update = calls.find(
      (c) => c.table === 'organizer_private' && c.method === 'update',
    );
    expect(update?.args[0]).toEqual({ kyc_status: 'submitted' });
  });
});

describe('verification DTO validation', () => {
  it('upper-cases a PAN and rejects a malformed one', async () => {
    const good = plainToInstance(SetPanDto, { pan: ' abcde1234f ' });
    expect(good.pan).toBe(PAN);
    expect(await validate(good)).toHaveLength(0);
    const bad = plainToInstance(SetPanDto, { pan: 'ABCDE12345' });
    expect(await validate(bad)).toHaveLength(1);
  });

  it('rejects a short account number without echoing it', async () => {
    const bad = plainToInstance(SetBankDto, {
      accountHolder: 'Asha Rao',
      bankName: 'HDFC',
      ifsc: 'hdfc0001234',
      accountNumber: '12345',
    });
    const errors = await validate(bad);
    expect(errors).toHaveLength(1);
    expect(JSON.stringify(errors[0].constraints)).not.toContain('12345');
  });
});
