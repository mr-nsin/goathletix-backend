import {
  ForbiddenException,
  NotFoundException,
  InternalServerErrorException,
} from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { OrganiserManagerGuard } from './organiser.guard';
import type { SupabaseService } from '../supabase.service';

function guardWith(result: { data: unknown; error: unknown }) {
  const maybeSingle = jest.fn().mockResolvedValue(result);
  const eq3 = jest.fn().mockReturnValue({ maybeSingle });
  const eq2 = jest.fn().mockReturnValue({ eq: eq3 });
  const eq1 = jest.fn().mockReturnValue({ eq: eq2 });
  const select = jest.fn().mockReturnValue({ eq: eq1 });
  const from = jest.fn().mockReturnValue({ select });
  return {
    guard: new OrganiserManagerGuard({
      client: { from },
    } as unknown as SupabaseService),
    eq1,
    eq2,
    eq3,
  };
}

const ORG = '00000000-0000-4000-8000-0000000000a1';

function ctx(user: { id: string } | undefined, organizerId?: string) {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ user, params: { organizerId } }),
    }),
  } as unknown as ExecutionContext;
}

describe('OrganiserManagerGuard', () => {
  it('allows an active owner of the organiser in the route', async () => {
    const { guard, eq1, eq2, eq3 } = guardWith({
      data: { role: 'owner' },
      error: null,
    });
    await expect(guard.canActivate(ctx({ id: 'u1' }, ORG))).resolves.toBe(true);
    expect(eq1).toHaveBeenCalledWith('organizer_id', ORG);
    expect(eq2).toHaveBeenCalledWith('user_id', 'u1');
    expect(eq3).toHaveBeenCalledWith('status', 'active');
  });

  it('allows an admin', async () => {
    const { guard } = guardWith({ data: { role: 'admin' }, error: null });
    await expect(guard.canActivate(ctx({ id: 'u1' }, ORG))).resolves.toBe(true);
  });

  it('refuses a plain member', async () => {
    const { guard } = guardWith({ data: { role: 'member' }, error: null });
    await expect(
      guard.canActivate(ctx({ id: 'u1' }, ORG)),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('refuses a user with no membership', async () => {
    const { guard } = guardWith({ data: null, error: null });
    await expect(
      guard.canActivate(ctx({ id: 'u1' }, ORG)),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('refuses when there is no signed-in user or no organiser in the route', async () => {
    const { guard } = guardWith({ data: { role: 'owner' }, error: null });
    await expect(guard.canActivate(ctx(undefined, ORG))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(guard.canActivate(ctx({ id: 'u1' }))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('fails closed with a 500 on a database error', async () => {
    const { guard } = guardWith({ data: null, error: { message: 'boom' } });
    await expect(
      guard.canActivate(ctx({ id: 'u1' }, ORG)),
    ).rejects.toBeInstanceOf(InternalServerErrorException);
  });

  it('answers 404 for an id that is not a UUID, without querying the database', async () => {
    const { guard } = guardWith({ data: { role: 'owner' }, error: null });
    await expect(
      guard.canActivate(ctx({ id: 'u1' }, 'not-a-uuid')),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
