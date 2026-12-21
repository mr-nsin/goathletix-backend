import type { Logger } from '@nestjs/common';
import type { SupabaseService } from '../supabase.service';

/**
 * Participant numbers (bibs, chest numbers, jersey numbers) from the number scheme an organiser saved
 * (event_number_schemes, migration 0037): a prefix, a first number, zero padding and optional reserved blocks per division.
 * A number is plain text on tickets.bib_number and unique per event (index tickets_bib_per_event), so two bookings confirmed at the
 * same moment can never share one: the loser of the race gets the next free number.
 */

type Client = SupabaseService['client'];

export interface NumberScheme {
  enabled: boolean;
  prefix: string;
  start_number: number;
  pad_digits: number;
  /** [{division_id, start, end}]: blocks kept for one division each. */
  ranges: { division_id: string; start: number; end: number }[];
}

export const SCHEME_COLUMNS =
  'enabled, prefix, start_number, pad_digits, ranges';
const PAGE = 1000;
const MAX_PAGES = 200;
const MAX_TRIES = 5;
/** Tickets that already count as paid entries and so get a number. */
const NUMBERED_STATUSES = ['confirmed', 'checked_in'];

/** The number as printed: prefix, then the digits padded with zeros to `pad_digits`. */
export function formatBib(
  s: Pick<NumberScheme, 'prefix' | 'pad_digits'>,
  n: number,
): string {
  return `${s.prefix}${String(n).padStart(s.pad_digits, '0')}`;
}

/** The numeric part of a stored number when it follows this scheme's prefix, else null (manual numbers like "A-14" stay as they are). */
export function numberOf(
  s: Pick<NumberScheme, 'prefix'>,
  bib: string | null,
): number | null {
  if (!bib || !bib.startsWith(s.prefix)) return null;
  const rest = bib.slice(s.prefix.length);
  return /^\d{1,9}$/.test(rest) ? Number(rest) : null;
}

/** Reads the jsonb ranges defensively (a malformed block is ignored). */
export function cleanRanges(raw: unknown): NumberScheme['ranges'] {
  if (!Array.isArray(raw)) return [];
  const out: NumberScheme['ranges'] = [];
  for (const r of raw) {
    const o = r as { division_id?: unknown; start?: unknown; end?: unknown };
    if (
      typeof o?.division_id === 'string' &&
      Number.isInteger(o.start) &&
      Number.isInteger(o.end) &&
      (o.end as number) >= (o.start as number)
    )
      out.push({
        division_id: o.division_id,
        start: o.start as number,
        end: o.end as number,
      });
  }
  return out;
}

export interface Waiting {
  id: string;
  division_id: string | null;
}

/**
 * Pure allocation: gives each waiting ticket the next free number, in the order given. A ticket whose division has a block takes the
 * next free number inside that block (none left: no number, reported as `unplaced`). Everyone else takes the next free number from
 * `start_number` that is outside every reserved block. `taken` holds the formatted numbers already used in the event.
 */
export function allocate(
  scheme: NumberScheme,
  waiting: Waiting[],
  taken: Set<string>,
): { picks: { id: string; bib: string }[]; unplaced: string[] } {
  const picks: { id: string; bib: string }[] = [];
  const unplaced: string[] = [];
  const blocks = scheme.ranges;
  const reserved = (n: number) =>
    blocks.some((b) => n >= b.start && n <= b.end);
  const cursor = new Map<string, number>();
  let general = scheme.start_number;

  for (const w of waiting) {
    const block = w.division_id
      ? blocks.find((b) => b.division_id === w.division_id)
      : undefined;
    let bib: string | null = null;
    if (block) {
      let n = cursor.get(block.division_id) ?? block.start;
      while (n <= block.end && taken.has(formatBib(scheme, n))) n += 1;
      if (n <= block.end) {
        bib = formatBib(scheme, n);
        cursor.set(block.division_id, n + 1);
      } else cursor.set(block.division_id, n);
    } else {
      let n = general;
      while (reserved(n) || taken.has(formatBib(scheme, n))) n += 1;
      bib = formatBib(scheme, n);
      general = n + 1;
    }
    if (bib === null) {
      unplaced.push(w.id);
      continue;
    }
    taken.add(bib);
    picks.push({ id: w.id, bib });
  }
  return { picks, unplaced };
}

/** The saved scheme when it is switched on, else null. A table that is not there yet counts as no scheme. */
export async function loadScheme(
  client: Client,
  eventId: string,
): Promise<NumberScheme | null> {
  const { data, error } = await client
    .from('event_number_schemes')
    .select(SCHEME_COLUMNS)
    .eq('event_id', eventId)
    .maybeSingle();
  if (error || !data) return null;
  const row = data as unknown as Record<string, unknown>;
  if (row.enabled !== true) return null;
  return {
    enabled: true,
    prefix: typeof row.prefix === 'string' ? row.prefix : '',
    start_number: Number.isInteger(row.start_number)
      ? (row.start_number as number)
      : 1,
    pad_digits: Number.isInteger(row.pad_digits)
      ? (row.pad_digits as number)
      : 0,
    ranges: cleanRanges(row.ranges),
  };
}

/** Every number in use in the event, read page by page (an event can pass the 1000-row limit of one request). */
async function takenNumbers(
  client: Client,
  eventId: string,
): Promise<Set<string>> {
  const taken = new Set<string>();
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await client
      .from('tickets')
      .select('bib_number')
      .eq('event_id', eventId)
      .not('bib_number', 'is', null)
      .order('id')
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (error) throw new Error(`used numbers: ${error.message}`);
    const rows = (data ?? []) as { bib_number: string | null }[];
    for (const r of rows) if (r.bib_number) taken.add(r.bib_number);
    if (rows.length < PAGE) break;
  }
  return taken;
}

/** Paid entries without a number, oldest first. `orderId` limits it to one booking. */
async function waitingTickets(
  client: Client,
  eventId: string,
  orderId?: string,
): Promise<Waiting[]> {
  const out: Waiting[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    let q = client
      .from('tickets')
      .select('id, division_id')
      .eq('event_id', eventId)
      .is('bib_number', null)
      .in('status', NUMBERED_STATUSES);
    if (orderId) q = q.eq('order_id', orderId);
    const { data, error } = await q
      .order('created_at')
      .order('id')
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (error) throw new Error(`waiting tickets: ${error.message}`);
    const rows = (data ?? []) as Waiting[];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

export interface AssignResult {
  assigned: number;
  /** Entries whose division block is full: they get no number until the organiser sets one. */
  unplaced: number;
}

/**
 * Numbers the paid entries of an event (or of one booking) that have no number yet, using the saved scheme. Safe to repeat: it
 * only touches tickets without a number, and a number another request just took (unique violation) is skipped for the next free one.
 * Does nothing (returns zeros) when the event has no switched-on scheme.
 */
export async function assignSchemeBibs(
  client: Client,
  logger: Logger,
  eventId: string,
  orderId?: string,
  scheme?: NumberScheme | null,
): Promise<AssignResult> {
  const s = scheme === undefined ? await loadScheme(client, eventId) : scheme;
  if (!s) return { assigned: 0, unplaced: 0 };
  const waiting = await waitingTickets(client, eventId, orderId);
  if (waiting.length === 0) return { assigned: 0, unplaced: 0 };
  const taken = await takenNumbers(client, eventId);
  const { picks, unplaced } = allocate(s, waiting, taken);

  let assigned = 0;
  for (const pick of picks) {
    let bib = pick.bib;
    for (let tries = 0; tries < MAX_TRIES; tries++) {
      const res = await client
        .from('tickets')
        .update({ bib_number: bib })
        .eq('id', pick.id)
        .is('bib_number', null);
      if (!res.error) {
        assigned += 1;
        break;
      }
      if (res.error.code !== '23505') {
        throw new Error(`assign number: ${res.error.message}`);
      }
      // Someone else took it a moment ago: ask for the next free one.
      taken.add(bib);
      const again = allocate(
        s,
        [
          {
            id: pick.id,
            division_id:
              waiting.find((w) => w.id === pick.id)?.division_id ?? null,
          },
        ],
        taken,
      );
      if (again.picks.length === 0) {
        unplaced.push(pick.id);
        break;
      }
      bib = again.picks[0].bib;
    }
  }
  if (unplaced.length > 0)
    logger.warn(
      `event ${eventId}: ${unplaced.length} entries have no number (their division block is full)`,
    );
  return { assigned, unplaced: unplaced.length };
}
