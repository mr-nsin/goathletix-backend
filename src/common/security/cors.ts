import { Logger } from '@nestjs/common';
import type {
  CorsOptions,
  CorsOptionsDelegate,
} from '@nestjs/common/interfaces/external/cors-options.interface';
import type { IncomingHttpHeaders } from 'http';

const DEV_ORIGINS = ['http://localhost:3001', 'http://127.0.0.1:3001'];
const logger = new Logger('Cors');
let warnedDenyAll = false;

/** Parses CORS_ORIGINS (comma list). Blank entries and "*" are dropped: a wildcard is exactly what this replaces. */
export function parseOrigins(raw: string | undefined): string[] {
  const out: string[] = [];
  for (const part of (raw ?? '').split(',')) {
    const origin = part.trim().replace(/\/+$/, '');
    if (!origin || origin === '*') continue;
    if (!/^https?:\/\/[^\s/]+$/i.test(origin)) continue;
    out.push(origin.toLowerCase());
  }
  return out;
}

/** The origins allowed to call the API from a browser. Production with CORS_ORIGINS unset allows none. */
export function allowedOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  const configured = parseOrigins(env.CORS_ORIGINS);
  if (configured.length > 0) return configured;
  if (env.NODE_ENV === 'production') {
    if (!warnedDenyAll) {
      warnedDenyAll = true;
      logger.warn(
        'CORS_ORIGINS is not set in production: every cross-origin browser request is denied.',
      );
    }
    return [];
  }
  return DEV_ORIGINS;
}

/**
 * Allowlist CORS. A request from an unknown origin (or with no Origin header) gets no CORS headers,
 * so a browser refuses to read the answer; server-to-server callers are unaffected. No cookies are
 * used, so credentials stay off.
 */
export function buildCorsOptions(
  env: NodeJS.ProcessEnv = process.env,
): CorsOptions {
  const allowed = new Set(allowedOrigins(env));
  return {
    origin: (origin, callback) => {
      callback(null, Boolean(origin) && allowed.has(origin!.toLowerCase()));
    },
    credentials: false,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type', 'Accept', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id', 'Retry-After', 'Content-Disposition'],
    maxAge: 600,
  };
}

const ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
/**
 * The calls an organiser's own domain makes from the browser: the event and organiser pages and the
 * token links that open there. All are public. Sign-in, checkout and dashboards stay on our own host,
 * so nothing authenticated belongs in this list.
 */
const CUSTOM_DOMAIN_ROUTES: readonly [method: string, path: RegExp][] = (
  [
    ['GET', `/events/${ID}(/details|/results)?`],
    ['GET', '/domains/organisers/[a-z0-9-]+'],
    ['GET', '/certificates/verify/[^/]+'],
    ['GET', '/unsubscribe/[^/]+'],
    ['GET', '/guest/tickets/[^/]+'],
    ['POST', `/events/${ID}/waitlist`],
    ['POST', `/events/${ID}/questions`],
    ['POST', '/analytics/(clicks|experiments)'],
    ['POST', '/unsubscribe/[^/]+'],
    ['POST', '/guest/tickets/[^/]+/requests'],
  ] as const
).map(([method, path]) => [method, new RegExp(`^${path}/?$`, 'i')]);

export function isCustomDomainRoute(method: string, url: string): boolean {
  const verb = method.toUpperCase() === 'HEAD' ? 'GET' : method.toUpperCase();
  const path = url.split('?')[0];
  return CUSTOM_DOMAIN_ROUTES.some(([m, p]) => m === verb && p.test(path));
}

interface CorsRequest {
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
}

/**
 * The allowlist above, plus verified organiser domains on public routes only, never with credentials
 * or an Authorization header. A failed lookup leaves the origin unknown.
 */
export function buildCorsDelegate(
  env: NodeJS.ProcessEnv,
  isVerified: (origin: string) => Promise<boolean>,
): CorsOptionsDelegate<CorsRequest> {
  const base = buildCorsOptions(env);
  const listed = new Set(allowedOrigins(env));
  return (req, callback) => {
    const origin = req.headers.origin;
    const method =
      req.method === 'OPTIONS'
        ? req.headers['access-control-request-method']
        : req.method;
    if (
      !origin ||
      listed.has(origin.toLowerCase()) ||
      !method ||
      req.headers.authorization ||
      !isCustomDomainRoute(method, req.url)
    ) {
      callback(null, base);
      return;
    }
    void isVerified(origin)
      .catch(() => false)
      .then((ok) =>
        callback(
          null,
          ok
            ? {
                ...base,
                origin,
                methods: ['GET', 'HEAD', 'POST', 'OPTIONS'],
                allowedHeaders: ['Content-Type', 'Accept', 'X-Request-Id'],
              }
            : base,
        ),
      );
  };
}

/** Test hook: lets a spec observe the one-time warning again. */
export function resetCorsWarning(): void {
  warnedDenyAll = false;
}
