/**
 * Pure rules for the life of an event (GA-071 WP4). Calendar dates are `YYYY-MM-DD` strings handled by splitting and by
 * UTC day numbers, never `new Date(string)` on a local time, so no timezone shifts an event onto the neighbouring day.
 */

type Row = Record<string, unknown>;

/** `2027-01-10`, from a date or timestamp string; '' for anything else. */
export const dayOf = (value: unknown): string =>
  typeof value === 'string' ? value.split('T')[0].split(' ')[0] : '';

const dayNumber = (day: string): number => {
  const [y, m, d] = day.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
};

/** Whole days from `a` to `b` (negative when b is earlier). */
export const dayDiff = (a: string, b: string): number =>
  dayNumber(b) - dayNumber(a);

export const addDays = (day: string, days: number): string =>
  new Date((dayNumber(day) + days) * 86_400_000).toISOString().slice(0, 10);

/** Today's calendar date in India (UTC+5:30), the only timezone events are scheduled in. */
export const istToday = (now: number = Date.now()): string =>
  new Date(now + 330 * 60_000).toISOString().slice(0, 10);

/** Statuses an event moves out of by itself once its last day has passed. */
const AUTO_COMPLETE = new Set(['upcoming', 'closed']);

/** True when the event's last day (end date, else start date) is before today. */
export function isPast(row: Row, today: string): boolean {
  const last = dayOf(row.end_date) || dayOf(row.start_date);
  return Boolean(last) && last < today;
}

export function needsCompletion(row: Row, today: string): boolean {
  return (
    row.publication_status === 'published' &&
    AUTO_COMPLETE.has(
      typeof row.status === 'string' ? row.status : 'upcoming',
    ) &&
    isPast(row, today)
  );
}

/** The event with `status` shown as completed when it is past its end date. */
export function withDerivedStatus<T extends Row>(row: T, today: string): T {
  return needsCompletion(row, today) ? { ...row, status: 'completed' } : row;
}

/** Equal for the purpose of "did this change": null, undefined and '' are the same, numbers compare as numbers. */
export function sameValue(a: unknown, b: unknown): boolean {
  const norm = (v: unknown) =>
    v === undefined || v === null || v === '' ? null : v;
  const x = norm(a);
  const y = norm(b);
  if (x === null || y === null) return x === y;
  if (typeof x === 'object' || typeof y === 'object') {
    return JSON.stringify(x) === JSON.stringify(y);
  }
  if (
    (typeof x === 'number' || typeof y === 'number') &&
    Number.isFinite(Number(x)) &&
    Number.isFinite(Number(y))
  ) {
    return Number(x) === Number(y);
  }
  return (
    `${x as string | number | boolean}` === `${y as string | number | boolean}`
  );
}

/** Names of the columns in `next` whose value differs from `current`. */
export function changedFields(current: Row, next: Row): string[] {
  return Object.keys(next).filter((key) => !sameValue(current[key], next[key]));
}

/** Fields whose before and after values are safe and small enough to keep in the change log. */
export const LOGGED_VALUES = [
  'event_name',
  'venue',
  'city',
  'state',
  'start_date',
  'end_date',
  'address_line',
] as const;

/** Ticket-type fields that decide who may register: fixed once someone has. */
export const LOCKED_AFTER_SALES = [
  'min_age',
  'max_age',
  'gender',
  'ticket_kind',
  'distance_km',
  'team_size_min',
  'team_size_max',
] as const;

export const LOCKED_LABEL: Record<string, string> = {
  min_age: 'minimum age',
  max_age: 'maximum age',
  gender: 'gender',
  ticket_kind: 'kind',
  distance_km: 'distance',
  team_size_min: 'smallest team',
  team_size_max: 'largest team',
};
