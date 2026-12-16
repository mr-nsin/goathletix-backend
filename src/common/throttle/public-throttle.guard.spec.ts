import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerException } from '@nestjs/throttler';
import { PublicThrottleGuard, trustProxy } from './public-throttle.guard';
import { PublicThrottleModule } from './public-throttle.module';

function context(headers: Record<string, string>, ip = '10.0.0.1') {
  const res = { header: jest.fn() };
  const req = { headers, ip, socket: { remoteAddress: ip } };
  const handler = () => undefined;
  class Ctl {}
  return {
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
    getHandler: () => handler,
    getClass: () => Ctl,
  } as unknown as ExecutionContext;
}

describe('PublicThrottleGuard', () => {
  let guard: PublicThrottleGuard;
  const original = process.env.TRUST_PROXY;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [PublicThrottleModule],
    }).compile();
    guard = moduleRef.get(PublicThrottleGuard);
    await guard.onModuleInit();
    expect(moduleRef.get(Reflector)).toBeDefined();
  });
  afterEach(() => {
    if (original === undefined) delete process.env.TRUST_PROXY;
    else process.env.TRUST_PROXY = original;
  });

  it('trustProxy is off unless TRUST_PROXY is true or 1', () => {
    expect(trustProxy({})).toBe(false);
    expect(trustProxy({ TRUST_PROXY: 'no' })).toBe(false);
    expect(trustProxy({ TRUST_PROXY: '1' })).toBe(true);
    expect(trustProxy({ TRUST_PROXY: 'TRUE' })).toBe(true);
  });

  it('allows 30 requests then rejects the 31st', async () => {
    delete process.env.TRUST_PROXY;
    const ctx = context({});
    for (let i = 0; i < 30; i++) {
      await expect(guard.canActivate(ctx)).resolves.toBe(true);
    }
    await expect(guard.canActivate(ctx)).rejects.toThrow(ThrottlerException);
  });

  it('ignores X-Forwarded-For without TRUST_PROXY', async () => {
    delete process.env.TRUST_PROXY;
    for (let i = 0; i < 30; i++) {
      await guard.canActivate(context({ 'x-forwarded-for': `1.1.1.${i}` }));
    }
    await expect(
      guard.canActivate(context({ 'x-forwarded-for': '9.9.9.9' })),
    ).rejects.toThrow(ThrottlerException);
  });

  it('keys on X-Forwarded-For when TRUST_PROXY is set', async () => {
    process.env.TRUST_PROXY = 'true';
    for (let i = 0; i < 30; i++) {
      await guard.canActivate(
        context({ 'x-forwarded-for': '7.7.7.7, 10.0.0.1' }),
      );
    }
    await expect(
      guard.canActivate(context({ 'x-forwarded-for': '7.7.7.7' })),
    ).rejects.toThrow(ThrottlerException);
    await expect(
      guard.canActivate(context({ 'x-forwarded-for': '8.8.8.8' })),
    ).resolves.toBe(true);
  });
});
