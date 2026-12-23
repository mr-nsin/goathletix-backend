/* eslint-disable @typescript-eslint/unbound-method -- decorated handlers are passed as values to the guard, never called */
import {
  ForbiddenException,
  NotFoundException,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SellerManagerGuard } from './seller.guard';
import { RequireSellerPermission } from './seller.permissions';
import { sellerRoleHas, normaliseSellerRole } from './seller.permissions';
import { fakeSupabase, type Query } from './seller.testkit';

const SELLER = '11111111-1111-4111-8111-111111111111';
const OWNER = '22222222-2222-4222-8222-222222222222';
const STAFF = '33333333-3333-4333-8333-333333333333';
const STRANGER = '44444444-4444-4444-8444-444444444444';

class Routes {
  @RequireSellerPermission('products.write') write() {}
  @RequireSellerPermission('inventory.write') stock() {}
  bare() {}
}

function world(): (q: Query) => unknown {
  return (q) => {
    if (q.table === 'sellers')
      return { id: SELLER, owner_id: OWNER, status: 'active' };
    if (q.table === 'seller_members') {
      const user = q.ops.find(
        ([n, a]) => n === 'eq' && a[0] === 'user_id',
      )?.[1][1];
      return user === STAFF ? { role: 'member' } : null;
    }
    return null;
  };
}

function ctx(handler: () => void, user: string | undefined, sellerId = SELLER) {
  return {
    switchToHttp: () => ({
      getRequest: () => ({
        user: user ? { id: user } : undefined,
        params: { sellerId },
      }),
    }),
    getHandler: () => handler,
    getClass: () => Routes,
  } as unknown as ExecutionContext;
}

const guard = () =>
  new SellerManagerGuard(fakeSupabase(world()).supabase, new Reflector());
const proto = Routes.prototype;

describe('SellerManagerGuard', () => {
  it('lets the owner through and exposes the role', async () => {
    const c = ctx(proto.write, OWNER);
    await expect(guard().canActivate(c)).resolves.toBe(true);
  });
  it('answers 404 to someone with no link to the store', async () => {
    await expect(
      guard().canActivate(ctx(proto.write, STRANGER)),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
  it('answers 404 for a malformed id without touching the database', async () => {
    const { supabase, queries } = fakeSupabase(world());
    const g = new SellerManagerGuard(supabase, new Reflector());
    await expect(
      g.canActivate(ctx(proto.write, OWNER, 'nope')),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(queries).toHaveLength(0);
  });
  it('gives staff stock access but not product edits', async () => {
    await expect(guard().canActivate(ctx(proto.stock, STAFF))).resolves.toBe(
      true,
    );
    await expect(
      guard().canActivate(ctx(proto.write, STAFF)),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('makes a route without a permission owner-only', async () => {
    await expect(guard().canActivate(ctx(proto.bare, OWNER))).resolves.toBe(
      true,
    );
    await expect(
      guard().canActivate(ctx(proto.bare, STAFF)),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('needs a signed-in user', async () => {
    await expect(
      guard().canActivate(ctx(proto.write, undefined)),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('seller roles', () => {
  it('maps club_role values to seller roles', () => {
    expect(normaliseSellerRole('admin')).toBe('manager');
    expect(normaliseSellerRole('member')).toBe('staff');
    expect(normaliseSellerRole('owner')).toBe('owner');
    expect(normaliseSellerRole('left')).toBeNull();
  });
  it('keeps money and writes away from staff', () => {
    expect(sellerRoleHas('staff', 'payouts.read')).toBe(false);
    expect(sellerRoleHas('staff', 'products.write')).toBe(false);
    expect(sellerRoleHas('staff', 'inventory.write')).toBe(true);
    expect(sellerRoleHas('manager', 'payouts.read')).toBe(true);
  });
});
