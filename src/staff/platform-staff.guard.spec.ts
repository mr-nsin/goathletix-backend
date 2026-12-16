import { ForbiddenException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { PlatformStaffGuard } from './platform-staff.guard';

const STAFF = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

function ctx(userId?: string): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ user: userId ? { id: userId } : undefined }),
    }),
  } as unknown as ExecutionContext;
}

describe('PlatformStaffGuard', () => {
  const original = process.env.STAFF_USER_IDS;
  afterEach(() => {
    if (original === undefined) delete process.env.STAFF_USER_IDS;
    else process.env.STAFF_USER_IDS = original;
  });

  it('fails closed when the variable is unset', () => {
    delete process.env.STAFF_USER_IDS;
    expect(() => new PlatformStaffGuard().canActivate(ctx(STAFF))).toThrow(
      ForbiddenException,
    );
  });

  it('fails closed when the variable is empty or junk', () => {
    for (const v of ['', '  ,, ', 'not-a-uuid']) {
      process.env.STAFF_USER_IDS = v;
      expect(() => new PlatformStaffGuard().canActivate(ctx(STAFF))).toThrow(
        ForbiddenException,
      );
    }
  });

  it('rejects a non-staff user and a missing user', () => {
    process.env.STAFF_USER_IDS = `${STAFF}`;
    const guard = new PlatformStaffGuard();
    expect(() => guard.canActivate(ctx(OTHER))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(ctx())).toThrow(ForbiddenException);
  });

  it('admits listed staff, tolerating spaces and case', () => {
    process.env.STAFF_USER_IDS = ` ${OTHER} , ${STAFF.toUpperCase()}`;
    expect(new PlatformStaffGuard().canActivate(ctx(STAFF))).toBe(true);
  });
});
