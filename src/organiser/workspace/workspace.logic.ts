/**
 * Pure rules for the organiser workspace pages (war room, task manager, recycle bin, branding). No database in here.
 * Calendar dates are `YYYY-MM-DD` strings handled by splitting, never `new Date(string)` on a local time.
 */

/** Postgres undefined_table, or PostgREST's "not in the schema cache". */
export function isMissingTable(error: unknown): boolean {
  const e = error as { code?: unknown } | null;
  return !!e && (e.code === '42P01' || e.code === 'PGRST205');
}

export const HEX_COLOUR = /^#[0-9a-fA-F]{6}$/;

/** `#RRGGBB` in lower case, or null when the value is not a six digit hex colour. */
export function cleanColour(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim();
  return HEX_COLOUR.test(v) ? v.toLowerCase() : null;
}

/**
 * An https address, or null. Anything else (http, javascript:, data:, a path, an address with a login in it) is refused so a stored
 * link can never run script or leak a password.
 */
export function cleanHttpsUrl(value: unknown, max = 500): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim();
  if (!v || v.length > max) return null;
  let url: URL;
  try {
    url = new URL(v);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  if (!url.hostname.includes('.')) return null;
  return url.toString();
}

/** Start of the 15 minute slot a time falls in, as an ISO string (UTC). */
export function slotStart(iso: string): string | null {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  const SLOT = 15 * 60_000;
  return new Date(Math.floor(t / SLOT) * SLOT).toISOString();
}

export interface Slot {
  at: string;
  count: number;
}

/**
 * Check-ins per 15 minutes, oldest first, with empty slots filled in between the first and the last so a chart has no gaps.
 * At most `max` slots are returned (the latest ones).
 */
export function checkInSlots(times: string[], max = 48): Slot[] {
  const counts = new Map<number, number>();
  for (const iso of times) {
    const s = slotStart(iso);
    if (!s) continue;
    const key = Date.parse(s);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  if (counts.size === 0) return [];
  const keys = [...counts.keys()];
  const first = Math.min(...keys);
  const last = Math.max(...keys);
  const out: Slot[] = [];
  for (let t = first; t <= last; t += 15 * 60_000) {
    out.push({ at: new Date(t).toISOString(), count: counts.get(t) ?? 0 });
  }
  return out.slice(-max);
}

export const BIN_DAYS = 30;

/** Whole days left to restore, or null when the delete time is not known (the column is not applied yet). */
export function binDaysLeft(
  deletedAt: string | null | undefined,
  now: number = Date.now(),
): number | null {
  if (!deletedAt) return null;
  const t = Date.parse(deletedAt);
  if (Number.isNaN(t)) return null;
  const spent = Math.floor((now - t) / 86_400_000);
  return Math.max(0, BIN_DAYS - spent);
}

/** `YYYY-MM-DD` shifted by whole days. */
export function shiftDay(day: string, days: number): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
  if (!m) return null;
  const base = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date(base + days * 86_400_000).toISOString().slice(0, 10);
}

export interface TemplateTask {
  title: string;
  /** Days before the first day of the event (negative = before). */
  offset: number;
  priority: 'low' | 'normal' | 'high';
}

/** Sport-neutral things to settle before the day. Due dates count back from the event date. */
export const BEFORE_EVENT_DAY: readonly TemplateTask[] = [
  {
    title: 'Confirm the venue, permits and access times',
    offset: -21,
    priority: 'high',
  },
  {
    title: 'Check ticket types, prices and places on sale',
    offset: -14,
    priority: 'normal',
  },
  {
    title: 'Confirm medical cover, first aid and emergency contacts',
    offset: -10,
    priority: 'high',
  },
  {
    title: 'Brief volunteers and give each one a station',
    offset: -7,
    priority: 'normal',
  },
  {
    title: 'Send participants the venue, timings and what to bring',
    offset: -3,
    priority: 'normal',
  },
  {
    title: 'Print or load the check-in list on every device',
    offset: -2,
    priority: 'high',
  },
  {
    title: 'Test signs, timing and sound, and pack the supplies',
    offset: -1,
    priority: 'normal',
  },
  {
    title: 'Walk the course or playing area and check safety',
    offset: -1,
    priority: 'high',
  },
];

const RACE_DAY: readonly TemplateTask[] = [
  {
    title: 'Brief volunteers and hand out their posts',
    offset: 0,
    priority: 'high',
  },
  {
    title: 'Set up the check-in and kit desks and test the scanners',
    offset: 0,
    priority: 'high',
  },
  {
    title: 'Confirm medical cover and emergency contacts are on site',
    offset: 0,
    priority: 'high',
  },
  { title: 'Check signs, water and toilets', offset: 0, priority: 'normal' },
  {
    title: 'Record finishers, winners and incidents',
    offset: 0,
    priority: 'normal',
  },
];

const AFTER_EVENT: readonly TemplateTask[] = [
  { title: 'Publish results', offset: 1, priority: 'high' },
  { title: 'Send certificates', offset: 3, priority: 'normal' },
  {
    title: 'Share photos and thank participants, volunteers and sponsors',
    offset: 3,
    priority: 'normal',
  },
  {
    title: 'Read feedback and note what to change next time',
    offset: 7,
    priority: 'normal',
  },
  {
    title: 'Settle vendor payments and pending refunds',
    offset: 7,
    priority: 'high',
  },
];

export const TASK_PACKS = {
  before: BEFORE_EVENT_DAY,
  race_day: RACE_DAY,
  after: AFTER_EVENT,
};
