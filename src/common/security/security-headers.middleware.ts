import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { trustProxy } from '../throttle/public-throttle.guard';

/** Same effect as helmet's defaults that matter for a JSON API, without the dependency. */
export function applySecurityHeaders(
  res: Pick<Response, 'setHeader' | 'removeHeader'>,
  env: NodeJS.ProcessEnv = process.env,
): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  res.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=(), payment=()',
  );
  res.removeHeader('X-Powered-By');
  if (env.NODE_ENV === 'production' || trustProxy(env)) {
    res.setHeader(
      'Strict-Transport-Security',
      'max-age=15552000; includeSubDomains',
    );
  }
}

/** Sets headers before the controller runs, so a controller's own Cache-Control or Content-Type is untouched. */
@Injectable()
export class SecurityHeadersMiddleware implements NestMiddleware {
  use(_req: Request, res: Response, next: NextFunction): void {
    applySecurityHeaders(res);
    next();
  }
}

export function securityHeadersMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  new SecurityHeadersMiddleware().use(req, res, next);
}
