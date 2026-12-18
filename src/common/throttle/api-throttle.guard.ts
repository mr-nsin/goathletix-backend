import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
} from '@nestjs/common';
import { createHash } from 'crypto';
import type { Request, Response } from 'express';
import { trustProxy } from './public-throttle.guard';
import { SlidingWindowLimiter } from './sliding-window';

const WINDOW_MS = 60_000;
/** Routes that need a signed-in user. Public routes keep PublicThrottleGuard. */
const PROTECTED_PREFIXES = ['/organiser', '/staff', '/me'];

function intFromEnv(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

export function clientKey(req: Request): string {
  if (trustProxy()) {
    const header = req.headers['x-forwarded-for'];
    const first = (Array.isArray(header) ? header[0] : header)
      ?.split(',')[0]
      ?.trim();
    if (first) return first;
  }
  return req.ip ?? req.socket?.remoteAddress ?? 'unknown';
}

/**
 * Global limit for authenticated routes (/organiser, /staff, /me): per bearer token and per client
 * address, sliding one-minute window. Defaults 300 per user and 600 per address; THROTTLE_USER_PER_MIN
 * and THROTTLE_IP_PER_MIN change them. The token is hashed, never stored or logged, and is not trusted
 * for identity here (the auth guard runs later), so a forged token only ever limits itself.
 */
@Injectable()
export class ApiThrottleGuard implements CanActivate {
  private readonly logger = new Logger(ApiThrottleGuard.name);
  private readonly perUser = new SlidingWindowLimiter(
    intFromEnv('THROTTLE_USER_PER_MIN', 300),
    WINDOW_MS,
  );
  private readonly perIp = new SlidingWindowLimiter(
    intFromEnv('THROTTLE_IP_PER_MIN', 600),
    WINDOW_MS,
  );

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    if (req.method === 'OPTIONS') return true;
    const path = (req.originalUrl ?? req.url ?? '').split('?')[0];
    if (
      !PROTECTED_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`))
    ) {
      return true;
    }

    const ip = this.perIp.hit(clientKey(req));
    const auth = req.headers.authorization;
    const user = auth
      ? this.perUser.hit(createHash('sha256').update(auth).digest('hex'))
      : { allowed: true, retryAfterSeconds: 0 };
    if (ip.allowed && user.allowed) return true;

    const retry = Math.max(ip.retryAfterSeconds, user.retryAfterSeconds);
    http.getResponse<Response>().setHeader('Retry-After', String(retry));
    this.logger.warn(`429 ${req.method} ${path} retry=${retry}s`);
    throw new HttpException(
      `Too many requests. Please wait ${retry} seconds and try again.`,
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
