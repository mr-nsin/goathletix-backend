import {
  ConflictException,
  ForbiddenException,
  GoneException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { SupabaseService } from '../../supabase.service';
import {
  acceptPath,
  hashToken,
  invitationState,
  isMissingSchema,
  newToken,
  sameEmail,
} from './invitations.logic';
import { InvitationsService } from './invitations.service';

type Result = { data: unknown; error: unknown };
type Call = { table: string; method: string; args: unknown[] };

/** Each from() takes the next queued result. Every builder call is recorded. */
function mock(results: Result[]) {
  const calls: Call[] = [];
  const from = (table: string) => {
    const result = results.shift() ?? { data: null, error: null };
    const b: Record<string, unknown> = {
      then: (done: (r: Result) => unknown) =>
        Promise.resolve(result).then(done),
    };
    for (const m of [
      'select',
      'insert',
      'update',
      'eq',
      'in',
      'is',
      'order',
      'maybeSingle',
    ])
      b[m] = (...args: unknown[]) => {
        calls.push({ table, method: m, args });
        return b;
      };
    return b;
  };
  return {
    service: new InvitationsService({
      client: { from },
    } as unknown as SupabaseService),
    calls,
  };
}

const ok = (data: unknown): Result => ({ data, error: null });
const O = 'o1';
const future = () => new Date(Date.now() + 86_400_000).toISOString();
const past = () => new Date(Date.now() - 86_400_000).toISOString();
const row = (over: Record<string, unknown> = {}) => ({
  id: 'i1',
  organizer_id: O,
  email: 'jane@doe.com',
  role: 'finance',
  event_ids: null,
  invited_by: 'owner1',
  expires_at: future(),
  accepted_at: null,
  revoked_at: null,
  created_at: 'x',
  ...over,
});
const jane = { id: 'u9', email: 'Jane@Doe.com' };

describe('invitation logic', () => {
  it('hashes the token with SHA-256 and never returns it', () => {
    const t = newToken();
    expect(t.length).toBeGreaterThanOrEqual(43);
    expect(hashToken(t)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(t)).not.toContain(t);
    expect(hashToken('a')).toBe(hashToken('a'));
    expect(acceptPath('abc')).toBe('/organisers/accept-invite?token=abc');
  });
  it('states and email matching', () => {
    const now = new Date();
    expect(invitationState(row(), now)).toBe('pending');
    expect(invitationState(row({ expires_at: past() }), now)).toBe('expired');
    expect(invitationState(row({ revoked_at: 'x' }), now)).toBe('revoked');
    expect(invitationState(row({ accepted_at: 'x' }), now)).toBe('accepted');
    expect(sameEmail('A@B.com', ' a@b.COM')).toBe(true);
    expect(sameEmail(null, 'a@b.com')).toBe(false);
  });
  it('recognises a missing table or column', () => {
    expect(isMissingSchema({ code: '42P01' })).toBe(true);
    expect(isMissingSchema({ message: 'Could not find the table x' })).toBe(
      true,
    );
    expect(isMissingSchema({ code: '23505', message: 'dup' })).toBe(false);
  });
});

describe('InvitationsService.create', () => {
  it('stores only the hash and returns the one-time accept path with a 7 day expiry', async () => {
    const { service, calls } = mock([
      ok(null), // revoke stale
      ok({ id: 'i1' }), // insert
      ok(null), // audit
    ]);
    const out = await service.create(
      O,
      'owner1',
      'jane@doe.com',
      'finance',
      undefined,
    );
    const token = new URL(out.acceptPath, 'http://x').searchParams.get(
      'token',
    )!;
    expect(out.acceptPath.startsWith('/organisers/accept-invite?token=')).toBe(
      true,
    );
    const insert = calls.find((c) => c.method === 'insert')!;
    const body = insert.args[0] as Record<string, unknown>;
    expect(body.token_hash).toBe(hashToken(token));
    expect(JSON.stringify(calls)).not.toContain(token);
    const days = (new Date(out.expiresAt).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThanOrEqual(7);
    expect(out.mode).toBe('invited');
  });

  it('answers 503 with a plain message when the table is missing', async () => {
    const { service } = mock([
      {
        data: null,
        error: {
          code: '42P01',
          message: 'relation "organizer_invitations" does not exist',
        },
      },
    ]);
    const err = await service
      .create(O, 'owner1', 'a@b.com', 'viewer', undefined)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ServiceUnavailableException);
    expect(
      JSON.stringify((err as ServiceUnavailableException).getResponse()),
    ).toContain('not switched on');
  });

  it('answers 503 for a role the database does not have yet', async () => {
    const { service } = mock([
      ok(null),
      {
        data: null,
        error: {
          code: '22P02',
          message: 'invalid input value for enum club_role: "viewer"',
        },
      },
    ]);
    await expect(
      service.create(O, 'owner1', 'a@b.com', 'viewer', undefined),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('limits a check_in invitation to events of this organiser', async () => {
    const { service } = mock([ok([{ id: 'e1' }])]);
    await expect(
      service.create(O, 'owner1', 'a@b.com', 'check_in', ['e1', 'e2']),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('InvitationsService.listPending and revoke', () => {
  it('lists only live invitations and never a token or hash', async () => {
    const { service } = mock([
      ok([row(), row({ id: 'i2', expires_at: past() })]),
    ]);
    const out = await service.listPending(O);
    expect(out.data.map((r) => r.id)).toEqual(['i1']);
    expect(JSON.stringify(out)).not.toMatch(/token/i);
  });

  it('revokes a pending invitation and refuses one already used', async () => {
    const a = mock([ok([{ id: 'i1', email: 'jane@doe.com' }]), ok(null)]);
    await expect(a.service.revoke(O, 'owner1', 'i1')).resolves.toEqual({
      id: 'i1',
      revoked: true,
    });
    const b = mock([ok([])]);
    await expect(b.service.revoke(O, 'owner1', 'i1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('InvitationsService.accept', () => {
  it('creates the membership with the invited role, once', async () => {
    const { service, calls } = mock([
      ok(row()), // lookup
      ok(null), // current membership: none
      ok([{ id: 'i1' }]), // claim
      ok(null), // insert member
      ok(null), // audit
    ]);
    const out = await service.accept(jane, 'tok'.repeat(10));
    expect(out).toEqual({ organizerId: O, role: 'finance' });
    const insert = calls.find(
      (c) => c.table === 'organizer_members' && c.method === 'insert',
    )!;
    expect(insert.args[0]).toMatchObject({
      organizer_id: O,
      user_id: 'u9',
      role: 'finance',
      status: 'active',
    });
    const claim = calls.find(
      (c) => c.table === 'organizer_invitations' && c.method === 'update',
    )!;
    expect(Object.keys(claim.args[0] as object)).toEqual(['accepted_at']);
  });

  it('looks the invitation up by hash, not by token', async () => {
    const { service, calls } = mock([ok(null)]);
    const token = 'x'.repeat(30);
    await service.accept(jane, token).catch(() => undefined);
    expect(
      calls.find((c) => c.method === 'eq' && c.args[0] === 'token_hash')
        ?.args[1],
    ).toBe(hashToken(token));
  });

  it('refuses an unknown token', async () => {
    const { service } = mock([ok(null)]);
    await expect(service.accept(jane, 'x'.repeat(30))).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('refuses an expired and a revoked invitation with plain messages', async () => {
    const expired = mock([ok(row({ expires_at: past() }))]);
    await expect(expired.service.accept(jane, 'x'.repeat(30))).rejects.toThrow(
      /expired/,
    );
    const revoked = mock([ok(row({ revoked_at: 'x' }))]);
    const err = await revoked.service
      .accept(jane, 'x'.repeat(30))
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GoneException);
    expect((err as Error).message).toMatch(/cancelled/);
  });

  it('refuses a used invitation', async () => {
    const { service } = mock([ok(row({ accepted_at: 'x' }))]);
    await expect(service.accept(jane, 'x'.repeat(30))).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('refuses a different signed-in email and does not reveal the invited address', async () => {
    const { service } = mock([ok(row())]);
    const err = await service
      .accept({ id: 'u1', email: 'other@x.com' }, 'x'.repeat(30))
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ForbiddenException);
    expect((err as Error).message).not.toContain('jane@doe.com');
    expect((err as Error).message).toContain('j***@d***.com');
  });

  it('is single use: a lost race on the claim is refused', async () => {
    const { service, calls } = mock([ok(row()), ok(null), ok([])]);
    await expect(service.accept(jane, 'x'.repeat(30))).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(
      calls.some(
        (c) => c.table === 'organizer_members' && c.method === 'insert',
      ),
    ).toBe(false);
  });

  it('reactivates a removed member instead of inserting a second row', async () => {
    const { service, calls } = mock([
      ok(row({ role: 'check_in', event_ids: ['e1'] })),
      ok({ role: 'viewer', status: 'removed' }),
      ok([{ id: 'i1' }]),
      ok(null),
      ok(null),
    ]);
    await service.accept(jane, 'x'.repeat(30));
    const update = calls.find(
      (c) => c.table === 'organizer_members' && c.method === 'update',
    )!;
    expect(update.args[0]).toEqual({
      role: 'check_in',
      status: 'active',
      event_ids: ['e1'],
    });
  });

  it('refuses someone already on the team', async () => {
    const { service } = mock([
      ok(row()),
      ok({ role: 'admin', status: 'active' }),
    ]);
    await expect(service.accept(jane, 'x'.repeat(30))).rejects.toThrow(
      /already on this team/,
    );
  });

  it('answers 503 when the invitations table is missing', async () => {
    const { service } = mock([
      {
        data: null,
        error: { code: 'PGRST205', message: 'Could not find the table' },
      },
    ]);
    await expect(service.accept(jane, 'x'.repeat(30))).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
