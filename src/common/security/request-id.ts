import { randomUUID } from 'crypto';
import type { NextFunction, Request, Response } from 'express';

const VALID_ID = /^[A-Za-z0-9-]{8,64}$/;

/** Accepts a caller's id only when it is 8 to 64 letters, digits or dashes; otherwise a new UUID. */
export function resolveRequestId(incoming: unknown): string {
  const value: unknown = Array.isArray(incoming)
    ? (incoming as unknown[])[0]
    : incoming;
  return typeof value === 'string' && VALID_ID.test(value)
    ? value
    : randomUUID();
}

export type RequestWithId = Request & { requestId?: string };

/** Reads or creates X-Request-Id, stores it on the request, and echoes it on the response. */
export function requestIdMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const id = resolveRequestId(req.headers['x-request-id']);
  (req as RequestWithId).requestId = id;
  res.setHeader('X-Request-Id', id);
  next();
}
