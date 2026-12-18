import { ExecutionContext } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerException } from '@nestjs/throttler';
import { PublicThrottleGuard } from '../common/throttle/public-throttle.guard';
import { PublicThrottleModule } from '../common/throttle/public-throttle.module';
import {
  InternalKeyGuard,
  RegistrationsController,
} from './registrations.controller';

const ctx = (ip: string) => {
  const req = { headers: {}, ip, socket: { remoteAddress: ip } };
  const res = { header: jest.fn() };
  return {
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
    // eslint-disable-next-line @typescript-eslint/unbound-method
    getHandler: () => RegistrationsController.prototype.create,
    getClass: () => RegistrationsController,
  } as unknown as ExecutionContext;
};

describe('POST /registrations throttle', () => {
  it('lets 10 requests a minute through per address and answers the 11th with 429', async () => {
    const mod = await Test.createTestingModule({
      imports: [PublicThrottleModule],
    }).compile();
    const guard = mod.get(PublicThrottleGuard);
    await guard.onModuleInit();
    for (let i = 0; i < 10; i++)
      await expect(guard.canActivate(ctx('10.1.1.1'))).resolves.toBe(true);
    await expect(guard.canActivate(ctx('10.1.1.1'))).rejects.toBeInstanceOf(
      ThrottlerException,
    );
    await expect(guard.canActivate(ctx('10.2.2.2'))).resolves.toBe(true);
  });
});

describe('InternalKeyGuard', () => {
  const run = (header?: string) =>
    new InternalKeyGuard().canActivate({
      switchToHttp: () => ({
        getRequest: () => ({
          headers: header ? { 'x-internal-key': header } : {},
        }),
      }),
    } as unknown as ExecutionContext);
  afterEach(() => delete process.env.INTERNAL_JOB_KEY);
  it('does not exist without INTERNAL_JOB_KEY', () =>
    expect(() => run('x')).toThrow());
  it('refuses a wrong key and accepts the right one', () => {
    process.env.INTERNAL_JOB_KEY = 'job-key';
    expect(() => run('nope')).toThrow();
    expect(() => run()).toThrow();
    expect(run('job-key')).toBe(true);
  });
});
