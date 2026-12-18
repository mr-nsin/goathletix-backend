import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { SupabaseService } from '../../supabase.service';
import { maskEmail, removesOwner } from './team.logic';
import { InvitationsService } from './invitations.service';
import { TeamService } from './team.service';

const svc = (supabase: SupabaseService) =>
  new TeamService(supabase, new InvitationsService(supabase));

type Result = { data: unknown; error: unknown };

/** Each from() takes the next queued result; updates are recorded. */
function mock(
  results: Result[],
  users: Array<{ id: string; email: string }> = [],
) {
  const updates: unknown[] = [];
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
        if (m === 'update' && table === 'organizer_members')
          updates.push(args[0]);
        return b;
      };
    return b;
  };
  const auth = {
    admin: {
      getUserById: () =>
        Promise.resolve({ data: { user: { email: 'jane@doe.com' } } }),
      listUsers: () => Promise.resolve({ data: { users }, error: null }),
    },
  };
  return {
    supabase: { client: { from, auth } } as unknown as SupabaseService,
    updates,
  };
}

const ok = (data: unknown): Result => ({ data, error: null });
const O = 'o1';

describe('team logic', () => {
  it('masks emails', () => {
    expect(maskEmail('jane@doe.com')).toBe('j***@d***.com');
    expect(maskEmail(null)).toBeNull();
  });
  it('detects owner removal', () => {
    const owner = { role: 'owner', status: 'active' };
    expect(removesOwner(owner, { role: 'admin' })).toBe(true);
    expect(removesOwner(owner, { status: 'removed' })).toBe(true);
    expect(removesOwner(owner, { role: 'owner' })).toBe(false);
    expect(
      removesOwner({ role: 'admin', status: 'active' }, { role: 'member' }),
    ).toBe(false);
  });
});

describe('TeamService', () => {
  it('masks emails for a non-owner caller', async () => {
    const { supabase } = mock([
      ok({ role: 'admin', status: 'active' }),
      ok([
        {
          user_id: 'u1',
          role: 'admin',
          status: 'active',
          created_at: 'x',
          updated_at: 'x',
          profiles: { full_name: 'Jane' },
        },
      ]),
    ]);
    const out = await svc(supabase).list(O, 'u1');
    expect(out.data[0].email).toBe('j***@d***.com');
    expect(out.meta.canManage).toBe(false);
  });

  it('shows full emails to an owner', async () => {
    const { supabase } = mock([
      ok({ role: 'owner', status: 'active' }),
      ok([
        {
          user_id: 'u1',
          role: 'owner',
          status: 'active',
          created_at: 'x',
          updated_at: 'x',
          profiles: null,
        },
      ]),
    ]);
    const out = await svc(supabase).list(O, 'u1');
    expect(out.data[0].email).toBe('jane@doe.com');
  });

  it('refuses an invite from a non-owner', async () => {
    const { supabase } = mock([ok({ role: 'admin', status: 'active' })]);
    await expect(
      svc(supabase).invite(O, 'u1', {
        email: 'a@b.com',
        role: 'member',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('reports an invitee without an account as 422', async () => {
    const { supabase } = mock([ok({ role: 'owner', status: 'active' })], []);
    await expect(
      svc(supabase).invite(O, 'u1', {
        email: 'a@b.com',
        role: 'member',
        method: 'direct',
      }),
    ).rejects.toMatchObject({ status: 422 });
  });

  it('404s a member of another organiser', async () => {
    const { supabase } = mock([
      ok({ role: 'owner', status: 'active' }),
      ok(null),
    ]);
    await expect(
      svc(supabase).update(O, 'u1', 'u9', { role: 'admin' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('protects the last active owner from demotion and removal', async () => {
    for (const run of [
      (s: TeamService) => s.update(O, 'u1', 'u1', { role: 'admin' }),
      (s: TeamService) => s.deactivate(O, 'u1', 'u1'),
    ]) {
      const { supabase, updates } = mock([
        ok({ role: 'owner', status: 'active' }),
        ok({ role: 'owner', status: 'active' }),
        ok([{ user_id: 'u1' }]),
      ]);
      await expect(run(svc(supabase))).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(updates).toHaveLength(0);
    }
  });

  it('lets an owner be demoted when another owner exists, and deactivation is a status change', async () => {
    const { supabase, updates } = mock([
      ok({ role: 'owner', status: 'active' }),
      ok({ role: 'owner', status: 'active' }),
      ok([{ user_id: 'u1' }, { user_id: 'u2' }]),
      ok(null),
    ]);
    const out = await svc(supabase).deactivate(O, 'u1', 'u1');
    expect(out.status).toBe('removed');
    expect(updates).toEqual([{ status: 'removed' }]);
  });

  it('makes an invitation link when the person has no account (auto)', async () => {
    const { supabase } = mock(
      [
        ok({ role: 'owner', status: 'active' }), // caller
        ok(null), // revoke stale
        ok({ id: 'i1' }), // insert invitation
        ok(null), // audit
      ],
      [],
    );
    const out = await svc(supabase).invite(O, 'u1', {
      email: 'New@Person.com',
      role: 'finance',
    });
    expect(out).toMatchObject({ mode: 'invited', email: 'new@person.com' });
    expect((out as { acceptPath: string }).acceptPath).toContain(
      '/organisers/accept-invite?token=',
    );
  });

  it('still adds an existing account straight away (auto)', async () => {
    const { supabase } = mock(
      [
        ok({ role: 'owner', status: 'active' }), // caller
        ok(null), // existing member: none
        ok(null), // insert member
        ok(null), // audit
      ],
      [{ id: 'u7', email: 'jane@doe.com' }],
    );
    const out = await svc(supabase).invite(O, 'u1', {
      email: 'jane@doe.com',
      role: 'viewer',
    });
    expect(out).toMatchObject({ mode: 'added', id: 'u7', role: 'viewer' });
  });

  it('answers 503 when the role is not in the database yet', async () => {
    const { supabase } = mock(
      [
        ok({ role: 'owner', status: 'active' }),
        ok(null),
        {
          data: null,
          error: {
            code: '22P02',
            message: 'invalid input value for enum club_role: "finance"',
          },
        },
      ],
      [{ id: 'u7', email: 'jane@doe.com' }],
    );
    await expect(
      svc(supabase).invite(O, 'u1', { email: 'jane@doe.com', role: 'finance' }),
    ).rejects.toMatchObject({ status: 503 });
  });

  it('limits a check_in member to chosen events and clears it when the role changes', async () => {
    const limit = mock([
      ok({ role: 'owner', status: 'active' }),
      ok({ role: 'check_in', status: 'active' }),
      ok(null),
      ok(null),
    ]);
    await svc(limit.supabase).update(O, 'u1', 'u9', {
      eventIds: ['11111111-1111-4111-8111-111111111111'],
    });
    expect(limit.updates).toEqual([
      { event_ids: ['11111111-1111-4111-8111-111111111111'] },
    ]);
    const clear = mock([
      ok({ role: 'owner', status: 'active' }),
      ok({ role: 'check_in', status: 'active' }),
      ok(null),
      ok(null),
    ]);
    await svc(clear.supabase).update(O, 'u1', 'u9', { role: 'viewer' });
    expect(clear.updates).toEqual([{ role: 'viewer', event_ids: null }]);
  });

  it('keeps the other changes when event_ids does not exist yet', async () => {
    const { supabase, updates } = mock([
      ok({ role: 'owner', status: 'active' }),
      ok({ role: 'check_in', status: 'active' }),
      {
        data: null,
        error: { code: '42703', message: 'column "event_ids" does not exist' },
      },
      ok(null),
      ok(null),
    ]);
    await svc(supabase).update(O, 'u1', 'u9', { role: 'viewer' });
    expect(updates).toEqual([
      { role: 'viewer', event_ids: null },
      { role: 'viewer' },
    ]);
  });
});
