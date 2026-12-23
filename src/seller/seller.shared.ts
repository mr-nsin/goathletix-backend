import { InternalServerErrorException, Logger } from '@nestjs/common';

export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface DbError {
  code?: string;
  message?: string;
}

const MISSING = new Set(['42P01', 'PGRST205', 'PGRST200', '42703', 'PGRST204']);

/** A table or column that the database does not have yet (pending SQL), as opposed to a real failure. */
export const isMissing = (e: DbError | null | undefined): boolean =>
  !!e && MISSING.has(e.code ?? '');
export const isMissingColumn = (e: DbError | null | undefined): boolean =>
  !!e && (e.code === '42703' || e.code === 'PGRST204');
export const isUniqueViolation = (e: DbError | null | undefined): boolean =>
  !!e && e.code === '23505';

/** Logs the error by code only and throws a plain 500. Never put database text in the response. */
export function fail(
  logger: Logger,
  label: string,
  e: DbError | null | undefined,
): never {
  logger.error(`${label} -> ${e?.code ?? 'error'}`);
  throw new InternalServerErrorException('Something went wrong. Try again.');
}

export interface Soft<T> {
  rows: T[];
  available: boolean;
  count: number;
}

/**
 * Runs a read that may target a table the database does not have yet. A missing table or column gives
 * `available: false` and no rows; any other error is a 500.
 */
export async function soft<T>(
  logger: Logger,
  label: string,
  query: PromiseLike<{
    data: T[] | null;
    error: DbError | null;
    count?: number | null;
  }>,
): Promise<Soft<T>> {
  const { data, error, count } = await query;
  if (error) {
    if (isMissing(error)) return { rows: [], available: false, count: 0 };
    return fail(logger, label, error);
  }
  return {
    rows: data ?? [],
    available: true,
    count: count ?? (data ?? []).length,
  };
}

export function pageArgs(page?: number, limit?: number) {
  const p = page ?? 1;
  const l = limit ?? 20;
  return { page: p, limit: l, from: (p - 1) * l, to: (p - 1) * l + l - 1 };
}

export const meta = (total: number, page: number, limit: number) => ({
  total,
  page,
  limit,
  totalPages: Math.max(1, Math.ceil(total / limit)),
});

/** Strips characters that have a meaning inside a PostgREST filter string. */
export const safeLike = (q: string) => q.replace(/[%_,()*\\]/g, ' ').trim();
