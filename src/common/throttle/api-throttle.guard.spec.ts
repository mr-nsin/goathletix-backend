import { HttpException, type ExecutionContext } from '@nestjs/common';
import { ApiThrottleGuard } from './api-throttle.guard';
import { SlidingWindowLimiter } from './sliding-window';

function ctx(path: string, auth?: string, ip = '1.1.1.1', method = 'GET') {
  const headers = jest.fn();
  const res = { setHeader: headers };
  const req = {
    method,
    originalUrl: path,
    headers: auth ? { authorization: auth } : {},
    ip,
  };
  const context = {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
  } as unknown as ExecutionContext;
  return { context, headers };
}

describe('SlidingWindowLimiter', () => {
  it('blocks after the limit and frees slots as the window slides', () => {
    let now = 0;
    const l = new SlidingWindowLimiter(2, 1000, () => now);
    expect(l.hit('k').allowed).toBe(true);
    now = 400;
    expect(l.hit('k').allowed).toBe(true);
    const blocked = l.hit('k');
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(1);
    now = 1001;
    expect(l.hit('k').allowed).toBe(true);
    expect(l.hit('other').allowed).toBe(true);
  });

  it('drops idle keys so memory stays bounded', () => {
    let now = 0;
    const l = new SlidingWindowLimiter(1, 1000, () => now, 3);
    l.hit('a');
    l.hit('b');
    now = 5000;
    l.hit('c'); // third call triggers a sweep
    expect(l.size()).toBe(1);
  });
});

describe('ApiThrottleGuard', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('answers 429 with Retry-After once a token passes its per-minute limit', () => {
    process.env.THROTTLE_USER_PER_MIN = '3';
    const guard = new ApiThrottleGuard();
    for (let i = 0; i < 3; i++) {
      expect(
        guard.canActivate(ctx('/organiser/x/events', 'Bearer t1').context),
      ).toBe(true);
    }
    const { context, headers } = ctx('/organiser/x/events', 'Bearer t1');
    let err: HttpException | undefined;
    try {
      guard.canActivate(context);
    } catch (e) {
      err = e as HttpException;
    }
    expect(err?.getStatus()).toBe(429);
    expect(String(err?.message)).toMatch(/Too many requests/);
    expect(headers).toHaveBeenCalledWith(
      'Retry-After',
      expect.stringMatching(/^\d+$/),
    );
    // another user from another address is not affected
    expect(
      guard.canActivate(
        ctx('/organiser/x/events', 'Bearer t2', '2.2.2.2').context,
      ),
    ).toBe(true);
  });

  it('limits one address across many tokens', () => {
    process.env.THROTTLE_IP_PER_MIN = '2';
    const guard = new ApiThrottleGuard();
    expect(
      guard.canActivate(ctx('/staff/organisers', 'Bearer a').context),
    ).toBe(true);
    expect(
      guard.canActivate(ctx('/staff/organisers', 'Bearer b').context),
    ).toBe(true);
    expect(() =>
      guard.canActivate(ctx('/staff/organisers', 'Bearer c').context),
    ).toThrow(HttpException);
  });

  it('leaves public routes and preflights alone', () => {
    process.env.THROTTLE_IP_PER_MIN = '1';
    const guard = new ApiThrottleGuard();
    for (let i = 0; i < 5; i++) {
      expect(guard.canActivate(ctx('/events?x=1').context)).toBe(true);
      expect(guard.canActivate(ctx('/certificates/verify/abc').context)).toBe(
        true,
      );
      expect(
        guard.canActivate(
          ctx('/organiser/x', undefined, '1.1.1.1', 'OPTIONS').context,
        ),
      ).toBe(true);
    }
  });
});
