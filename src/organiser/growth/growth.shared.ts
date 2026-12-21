import {
  InternalServerErrorException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { SupabaseService } from '../../supabase.service';

export const PAGE = 1000;
/** Pages read per query (50 pages = 50,000 rows) before a report says it is too big. */
export const MAX_PAGES = 50;
export const ID_CHUNK = 100;

const MISSING_TABLE = new Set(['42P01', 'PGRST205']);
const MISSING_COLUMN = new Set(['42703', 'PGRST204']);

export interface DbError {
  code?: string;
  message: string;
}
export type Page = PromiseLike<{ data: unknown; error: DbError | null }>;

export const isMissingTable = (e: DbError | null | undefined) =>
  !!e && MISSING_TABLE.has(e.code ?? '');
export const isMissingColumn = (e: DbError | null | undefined) =>
  !!e && MISSING_COLUMN.has(e.code ?? '');
export const isMissing = (e: DbError | null | undefined) =>
  isMissingTable(e) || isMissingColumn(e);

export const SETUP_MESSAGE =
  'This tool is not set up yet. The database update for it has not been applied. Ask the GoAthletix team to apply it, then try again.';

/** Raised by a write when a new table or column is not there yet: a clear 503, never a 500. */
export const notSetUp = () => new ServiceUnavailableException(SETUP_MESSAGE);

export function failWith(logger: Logger, what: string, error: DbError): never {
  if (isMissing(error)) throw notSetUp();
  logger.error(`${what} -> ${error.code ?? 'error'} ${error.message}`);
  throw new InternalServerErrorException(`Could not ${what}`);
}

/** The service key bypasses RLS, so every method proves the event belongs to the organiser in the route first. */
export async function assertEvent(
  supabase: SupabaseService,
  logger: Logger,
  organizerId: string,
  eventId: string,
) {
  const { data, error } = await supabase.client
    .from('events')
    .select('id, event_name')
    .eq('id', eventId)
    .eq('organizer_id', organizerId)
    .maybeSingle<{ id: string; event_name: string | null }>();
  if (error) failWith(logger, 'look up the event', error);
  if (!data) throw new NotFoundException('Event not found');
  return data;
}

export async function pageAll<T>(
  logger: Logger,
  what: string,
  build: (from: number, to: number) => Page,
): Promise<{ rows: T[]; truncated: boolean }> {
  const rows: T[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const from = page * PAGE;
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) failWith(logger, what, error);
    const got = (data ?? []) as T[];
    rows.push(...got);
    if (got.length < PAGE) return { rows, truncated: false };
  }
  return { rows, truncated: true };
}

/** Narrows a database answer (typed loosely by the client) to the row shape the query selected. */
export const typed = <T>(value: unknown): T => value as T;
