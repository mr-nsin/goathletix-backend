import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * Limits on the public booking route, on top of the per-IP throttle on the controller (10 a minute).
 * Counters live in memory: they reset on restart and are per server process, which is fine for one API instance; behind several
 * instances the per-IP guard and the database checks (unpaid-seat cap) still hold.
 */

export const LIMITS = {
  /** Bookings one email address may start per hour. */
  perEmailPerHour: 5,
  /** Bookings one event may take per minute, from everyone (a launch-day burst is fine, a flood is not). */
  perEventPerMinute: 120,
  /** Unpaid seats one email or mobile may hold on one event. */
  maxUnpaidSeatsPerContact: 4,
};

export class SlidingWindow {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  /** Records a hit and returns false when the key is over its limit (the hit is not recorded then). */
  take(key: string, now: number = Date.now()): boolean {
    const from = now - this.windowMs;
    const list = (this.hits.get(key) ?? []).filter((t) => t > from);
    if (list.length >= this.limit) {
      this.hits.set(key, list);
      return false;
    }
    list.push(now);
    this.hits.set(key, list);
    if (this.hits.size > 20_000) this.prune(from);
    return true;
  }

  private prune(from: number) {
    for (const [k, v] of this.hits) {
      if (v.every((t) => t <= from)) this.hits.delete(k);
    }
  }
}

export function tooMany(message: string): HttpException {
  return new HttpException(
    { statusCode: 429, message, error: 'Too Many Requests' },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}

/** Last ten digits of a phone number, the key a mobile is matched on (orders.buyer_phone_norm). */
export const phoneKey = (phone: string): string =>
  phone.replace(/\D/g, '').slice(-10);

/* ------------------------------------------------------------------ */
/* Captcha (Cloudflare Turnstile). Off unless CAPTCHA_SECRET is set.   */
/* ------------------------------------------------------------------ */

export const TURNSTILE_URL =
  'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export const captchaEnabled = (env: NodeJS.ProcessEnv = process.env): boolean =>
  Boolean(env.CAPTCHA_SECRET?.trim());

export type CaptchaVerdict = 'ok' | 'missing' | 'failed' | 'unavailable';

/**
 * 'ok' when the check is off or passed. When it is on, it fails closed: a missing token, a rejected token and an
 * unreachable verifier all refuse the booking.
 */
export async function verifyCaptcha(
  token: string | undefined,
  ip: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<CaptchaVerdict> {
  if (!captchaEnabled(env)) return 'ok';
  if (!token) return 'missing';
  try {
    const body = new URLSearchParams({
      secret: env.CAPTCHA_SECRET as string,
      response: token,
    });
    if (ip) body.set('remoteip', ip);
    const res = await fetchImpl(TURNSTILE_URL, { method: 'POST', body });
    if (!res.ok) return 'unavailable';
    const json = (await res.json()) as { success?: boolean };
    return json.success === true ? 'ok' : 'failed';
  } catch {
    return 'unavailable';
  }
}
