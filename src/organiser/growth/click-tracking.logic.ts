/**
 * Pure rules for the event page click counters. No database or HTTP in here.
 * A click is counted per event, Indian calendar day and kind. Nothing about the person is kept.
 */
export const CLICK_KINDS = [
  'register',
  'share',
  'calendar',
  'contact',
  'ref_arrival',
] as const;
export type ClickKind = (typeof CLICK_KINDS)[number];

export const CLICK_LABELS: Record<ClickKind, string> = {
  register: 'Register button',
  share: 'Share',
  calendar: 'Add to calendar',
  contact: 'Contact the organiser',
  ref_arrival: 'Arrived by a tracking link',
};

export interface ClickRow {
  day: string;
  kind: string;
  count: number;
}

const isKind = (k: string): k is ClickKind =>
  (CLICK_KINDS as readonly string[]).includes(k);

/** Totals by kind and by day. Rows of an unknown kind or with a bad count are ignored, never guessed at. */
export function summariseClicks(rows: readonly ClickRow[]) {
  const byKind = new Map<ClickKind, number>();
  const byDay = new Map<string, Map<ClickKind, number>>();
  let total = 0;
  for (const r of rows) {
    const n = Math.trunc(Number(r.count));
    if (!isKind(r.kind) || !Number.isFinite(n) || n <= 0) continue;
    total += n;
    byKind.set(r.kind, (byKind.get(r.kind) ?? 0) + n);
    const d = byDay.get(r.day) ?? new Map<ClickKind, number>();
    d.set(r.kind, (d.get(r.kind) ?? 0) + n);
    byDay.set(r.day, d);
  }
  return {
    total,
    by_kind: CLICK_KINDS.filter((k) => byKind.has(k)).map((k) => ({
      kind: k,
      label: CLICK_LABELS[k],
      count: byKind.get(k) ?? 0,
    })),
    per_day: [...byDay.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([day, kinds]) => ({
        day,
        total: [...kinds.values()].reduce((s, n) => s + n, 0),
        kinds: Object.fromEntries(kinds),
      })),
  };
}
