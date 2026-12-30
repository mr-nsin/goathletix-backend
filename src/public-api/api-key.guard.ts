import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { clientKey } from '../common/throttle/api-throttle.guard';
import { SlidingWindowLimiter } from '../common/throttle/sliding-window';
import { ApiKeysService } from '../organiser/platform/api-keys.service';
import type { ApiKeyScope } from '../organiser/platform/platform.dto';

export const PER_KEY_PER_MINUTE = 60;
export const PER_ADDRESS_PER_MINUTE = 120;
const SCOPE = 'ga:api-scope';
/** Exactly what generateApiKey() makes, so junk never reaches the database. */
const SHAPE = /^ga_[A-Za-z0-9_-]{32}$/;
const REFUSED = 'A valid API key is required';

/** The scope a route needs. A route without one is refused. */
export const RequireScope = (scope: ApiKeyScope) => SetMetadata(SCOPE, scope);

export interface ApiKeyRequest extends Request {
  apiKey: { id: string; organizerId: string };
}

/**
 * Authenticates the read-only API by organiser API key. The key is hashed and looked up by hash; a revoked key is
 * refused. The organiser comes from the key row and from nowhere else in the request. Limits are per client address
 * (before the key is checked, which also slows guessing) and per key. In memory, per server.
 */
@Injectable()
export class ApiKeyGuard implements CanActivate {
  private readonly perAddress = new SlidingWindowLimiter(
    PER_ADDRESS_PER_MINUTE,
    60_000,
  );
  private readonly perKey = new SlidingWindowLimiter(
    PER_KEY_PER_MINUTE,
    60_000,
  );

  constructor(
    private readonly keys: ApiKeysService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const req = http.getRequest<ApiKeyRequest>();
    const res = http.getResponse<Response>();
    res.setHeader('Cache-Control', 'no-store');
    this.limit(this.perAddress, clientKey(req), res);

    const bearer = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1];
    const header = req.headers['x-api-key'];
    const plaintext = bearer ?? (typeof header === 'string' ? header : '');
    if (!SHAPE.test(plaintext)) throw new UnauthorizedException(REFUSED);
    const key = await this.keys.resolveApiKey(plaintext);
    if (!key) throw new UnauthorizedException(REFUSED);
    this.limit(this.perKey, key.id, res);

    const scope = this.reflector.get<ApiKeyScope | undefined>(
      SCOPE,
      context.getHandler(),
    );
    if (!scope || !Array.isArray(key.scopes) || !key.scopes.includes(scope))
      throw new ForbiddenException(
        `This key does not have the ${scope ?? 'required'} scope`,
      );
    req.apiKey = { id: key.id, organizerId: key.organizer_id };
    void this.keys.touch(key.id);
    return true;
  }

  private limit(limiter: SlidingWindowLimiter, id: string, res: Response) {
    const hit = limiter.hit(id);
    if (hit.allowed) return;
    res.setHeader('Retry-After', String(hit.retryAfterSeconds));
    throw new HttpException(
      `Too many requests. Please wait ${hit.retryAfterSeconds} seconds and try again.`,
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
