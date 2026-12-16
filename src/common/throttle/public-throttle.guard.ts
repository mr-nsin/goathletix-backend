import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

interface ClientRequest {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
  socket?: { remoteAddress?: string };
}

/** True only when the operator has said a trusted proxy sets X-Forwarded-For (env TRUST_PROXY=true|1). */
export function trustProxy(env: NodeJS.ProcessEnv = process.env): boolean {
  const value = (env.TRUST_PROXY ?? '').trim().toLowerCase();
  return value === 'true' || value === '1';
}

/**
 * Rate limit for unauthenticated routes. Add `@UseGuards(PublicThrottleGuard)` to a controller or
 * handler and import PublicThrottleModule in the module that owns it.
 * The client key is the socket address; X-Forwarded-For is honoured only when TRUST_PROXY is set,
 * because otherwise any caller could pick their own key and dodge the limit.
 */
@Injectable()
export class PublicThrottleGuard extends ThrottlerGuard {
  protected getTracker(req: ClientRequest): Promise<string> {
    if (trustProxy()) {
      const header = req.headers?.['x-forwarded-for'];
      const first = (Array.isArray(header) ? header[0] : header)
        ?.split(',')[0]
        ?.trim();
      if (first) return Promise.resolve(first);
    }
    const ip = req.ip ?? req.socket?.remoteAddress ?? 'unknown';
    return Promise.resolve(ip);
  }
}
