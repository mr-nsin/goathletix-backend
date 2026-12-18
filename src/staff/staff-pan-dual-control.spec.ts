import {
  ConflictException,
  ForbiddenException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { SupabaseService } from '../supabase.service';
import { StaffKycService } from './staff-kyc.service';

const PAN = 'ABCDE1234F';
const ORG = '33333333-3333-4333-8333-333333333333';
const REQ = '44444444-4444-4444-8444-444444444444';
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

type Row = Record<string, unknown>;
interface Opts {
  table?: boolean; // dual control table exists
  request?: Row | null;
  claimRows?: Row[];
}

/** Table-aware fake: records every write so a test can read back what was stored. */
function fake(opts: Opts = {}) {
  const table = opts.table ?? true;
  const writes: { table: string; op: string; row: Row }[] = [];
  const missing = { code: 'PGRST205', message: 'not in schema cache' };
  const client = {
    from: (name: string) => {
      let op = 'select';
      let payload: Row = {};
      const b: Record<string, unknown> = {};
      const result = () => {
        if (name === 'kyc_pan_reveal_requests') {
          if (!table) return { data: null, error: missing };
          if (op === 'insert') return { data: { id: REQ }, error: null };
          if (op === 'update')
            return { data: opts.claimRows ?? [{ id: REQ }], error: null };
          return { data: opts.request ?? null, error: null };
        }
        if (name === 'organizer_private')
          return {
            data: { organizer_id: ORG, kyc_status: 'submitted' },
            error: null,
          };
        return { data: null, error: null };
      };
      const chain = () => b;
      for (const m of ['eq', 'is', 'limit', 'select', 'order']) b[m] = chain;
      b.insert = (row: Row) => {
        op = 'insert';
        payload = row;
        writes.push({ table: name, op, row });
        return b;
      };
      b.update = (row: Row) => {
        op = 'update';
        payload = row;
        writes.push({ table: name, op, row: payload });
        return b;
      };
      b.single = () => Promise.resolve(result());
      b.maybeSingle = () => Promise.resolve(result());
      b.then = (done: (r: unknown) => unknown) =>
        Promise.resolve(result()).then(done);
      return b;
    },
    rpc: jest.fn(() => Promise.resolve({ data: PAN, error: null })),
  };
  return {
    svc: new StaffKycService({ client } as unknown as SupabaseService),
    writes,
    rpc: client.rpc,
  };
}

const approved = (over: Row = {}): Row => ({
  id: REQ,
  organizer_id: ORG,
  requested_by: A,
  reason: 'kyc_review',
  approved_by: B,
  approved_at: new Date().toISOString(),
  consumed_at: null,
  created_at: new Date().toISOString(),
  ...over,
});

describe('PAN reveal dual control', () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    jest.spyOn(Logger.prototype, 'error').mockImplementation();
  });
  afterEach(() => jest.restoreAllMocks());

  it('a request stores who asked and why, and audits it', async () => {
    const { svc, writes } = fake();
    const out = await svc.requestPanReveal(ORG, A, {
      reason: 'support',
      note: 'payout query',
    });
    expect(out).toMatchObject({ request_id: REQ, status: 'pending' });
    expect(
      writes.find((w) => w.table === 'kyc_pan_reveal_requests')?.row,
    ).toMatchObject({
      requested_by: A,
      reason: 'support',
    });
    expect(
      writes.find((w) => w.table === 'organizer_audit_log')?.row,
    ).toMatchObject({
      action: 'kyc.pan_request',
    });
  });

  it('the same person cannot approve their own request', async () => {
    const { svc } = fake({
      request: approved({ approved_by: null, approved_at: null }),
    });
    await expect(svc.approvePanReveal(REQ, A)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('a different staff member can approve, once, and it is audited', async () => {
    const { svc, writes } = fake({
      request: approved({ approved_by: null, approved_at: null }),
    });
    await expect(svc.approvePanReveal(REQ, B)).resolves.toMatchObject({
      status: 'approved',
    });
    expect(writes.some((w) => w.row.action === 'kyc.pan_approve')).toBe(true);
    const again = fake({ request: approved() });
    await expect(again.svc.approvePanReveal(REQ, B)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('reveal needs an approved request once the table exists', async () => {
    const { svc, rpc } = fake();
    await expect(
      svc.revealPan(ORG, A, { reason: 'support' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('reveals once for the requester within 10 minutes, and audits it', async () => {
    const { svc, rpc, writes } = fake({ request: approved() });
    const out = await svc.revealPan(ORG, A, {
      reason: 'support',
      requestId: REQ,
    });
    expect(out.pan).toBe(PAN);
    expect(rpc).toHaveBeenCalledWith('get_organizer_pan', {
      p_organizer: ORG,
      p_actor: A,
      p_reason: 'kyc_review',
    });
    const audit = writes.find((w) => w.row.action === 'kyc.pan_reveal');
    expect(audit?.row.changes).toMatchObject({
      request_id: REQ,
      approved_by: B,
    });
    expect(JSON.stringify(writes)).not.toContain(PAN);
  });

  it.each([
    [
      'expired approval',
      approved({
        approved_at: new Date(Date.now() - 11 * 60_000).toISOString(),
      }),
      ConflictException,
    ],
    [
      'already used',
      approved({ consumed_at: new Date().toISOString() }),
      ConflictException,
    ],
    [
      'not approved',
      approved({ approved_by: null, approved_at: null }),
      ConflictException,
    ],
    ['someone else asked', approved({ requested_by: B }), ForbiddenException],
    [
      'another organiser',
      approved({ organizer_id: '55555555-5555-4555-8555-555555555555' }),
      ForbiddenException,
    ],
  ])('refuses a reveal with %s', async (_n, request, err) => {
    const { svc, rpc } = fake({ request });
    await expect(
      svc.revealPan(ORG, A, { reason: 'support', requestId: REQ }),
    ).rejects.toBeInstanceOf(err);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('loses a race for the single use', async () => {
    const { svc, rpc } = fake({ request: approved(), claimRows: [] });
    await expect(
      svc.revealPan(ORG, A, { reason: 'support', requestId: REQ }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('falls back to single-staff reveal with a warning when the table is missing', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const { svc, rpc } = fake({ table: false });
    const out = await svc.revealPan(ORG, A, { reason: 'support' });
    expect(out.pan).toBe(PAN);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls.join(' ')).toContain('20261219000001');
  });

  it('request and approve answer 503 when the table is missing', async () => {
    const { svc } = fake({ table: false });
    await expect(
      svc.requestPanReveal(ORG, A, { reason: 'support', note: 'long enough' }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(svc.approvePanReveal(REQ, B)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
