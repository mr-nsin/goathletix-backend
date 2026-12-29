/**
 * Organiser-saved event page sections stored as jsonb on `events` (GA-071). Read-only helpers: every
 * value is defensive (null / malformed jsonb => empty), capped, tag-stripped, and URLs are limited to
 * http(s). Items are mapped into the same shape the relational child tables already return so the
 * frontend needs no second reader.
 */

/** jsonb columns on `events`; selected together and dropped together on a 42703 retry. */
export const EVENT_EXTRAS_COLUMNS = [
  'schedule_items',
  'sponsor_items',
  'prize_items',
  'document_items',
  'gallery_items',
  'venue_extras',
  'inclusion_extras',
].join(', ');

export const MAX_EXTRA_ITEMS = 200;
const MAX_TEXT = 2000;

/** event_resources.kind for each organiser document type (mirrors the frontend DOC_KIND). */
const DOC_KIND: Record<string, string> = {
  handbook: 'athlete_guide',
  map: 'route_map',
  waiver: 'waiver_pdf',
  rulebook: 'rules',
  entryList: 'circular',
};

/** Plain text only: tags removed, control characters dropped, trimmed, capped. */
export function cleanText(v: unknown, max = MAX_TEXT): string | null {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const out = String(v)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, max);
  return out || null;
}

/** Absolute http(s) URL or null. */
export function safeHttpUrl(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (!s || s.length > MAX_TEXT || /[\s<>"]/.test(s)) return null;
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:' ? s : null;
  } catch {
    return null;
  }
}

/** jsonb array of plain objects (a JSON string is tolerated); anything else is []. */
export function jsonbList(v: unknown): Record<string, unknown>[] {
  let value = v;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (x): x is Record<string, unknown> =>
        !!x && typeof x === 'object' && !Array.isArray(x),
    )
    .slice(0, MAX_EXTRA_ITEMS);
}

function jsonbObject(v: unknown): Record<string, unknown> | null {
  let value = v;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function textList(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((x) => cleanText(x, 200))
    .filter((x): x is string => !!x)
    .slice(0, MAX_EXTRA_ITEMS);
}

function coord(v: unknown, limit: number): number | null {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= limit
    ? n
    : null;
}

/** Rank text ("1", "1-3", "Winner", "Top 3") -> award positions. */
function rankToPositions(rank: string): {
  from: number | null;
  to: number | null;
} {
  const t = rank.trim().toLowerCase();
  const range = /^(\d+)\s*(?:-|to|–)\s*(\d+)/.exec(t);
  if (range) return { from: Number(range[1]), to: Number(range[2]) };
  const top = /^top\s*(\d+)/.exec(t);
  if (top) return { from: 1, to: Number(top[1]) };
  const one = /^(\d+)/.exec(t);
  if (one) return { from: Number(one[1]), to: Number(one[1]) };
  if (/winner|champion|first/.test(t)) return { from: 1, to: 1 };
  if (/runner|second/.test(t)) return { from: 2, to: 2 };
  return { from: null, to: null };
}

/** IST instant for a schedule row, or null when the row carries no real date. */
function scheduleInstant(
  day: string,
  time: string,
  eventDate: string | null,
): string | null {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(day)
    ? day
    : !day && time && eventDate
      ? eventDate.slice(0, 10)
      : '';
  if (!d) return null;
  return /^\d{1,2}:\d{2}/.test(time)
    ? `${d}T${time.padStart(5, '0').slice(0, 5)}:00+05:30`
    : d;
}

export interface ExtrasContext {
  /** events.start_date, used to place a time-only schedule row. */
  startDate: string | null;
  /** ticket type id by lower-cased label, to resolve a prize's category. */
  categoryIdByLabel: Map<string, string>;
}

export function shapeScheduleItems(raw: unknown, ctx: ExtrasContext) {
  const out: {
    title: string;
    starts_at: string | null;
    ends_at: string | null;
    notes: string | null;
  }[] = [];
  for (const x of jsonbList(raw)) {
    const title = cleanText(x.title, 300);
    if (!title) continue;
    const day = cleanText(x.day, 60) ?? '';
    const time = cleanText(x.time, 20) ?? '';
    const at = scheduleInstant(day, time, ctx.startDate);
    const notes = [at ? '' : day, at ? '' : time, cleanText(x.detail) ?? '']
      .filter(Boolean)
      .join(' · ');
    out.push({
      title,
      starts_at: at,
      ends_at: null,
      notes: notes || null,
    });
  }
  return out;
}

export function shapeSponsorItems(raw: unknown) {
  const out: {
    name: string;
    tier: string | null;
    logo_url: string | null;
    website_url: string | null;
  }[] = [];
  for (const x of jsonbList(raw)) {
    const name = cleanText(x.name, 200);
    if (!name) continue;
    out.push({
      name,
      tier: cleanText(x.tier, 40),
      logo_url: safeHttpUrl(x.logo_url),
      website_url: safeHttpUrl(x.url),
    });
  }
  return out;
}

export function shapePrizeItems(raw: unknown, ctx: ExtrasContext) {
  const out: {
    position_from: number | null;
    position_to: number | null;
    cash_inr: number | null;
    prize_text: string | null;
    category_id: string | null;
  }[] = [];
  for (const x of jsonbList(raw)) {
    const rank = cleanText(x.rank, 60) ?? '';
    const prize = cleanText(x.prize, 300) ?? '';
    const value = cleanText(x.value, 60) ?? '';
    if (!prize && !value) continue;
    const pos = rankToPositions(rank);
    const num = Number(value.replace(/[,\s₹]/g, ''));
    const cash = value && Number.isFinite(num) && num >= 0 ? num : null;
    const text = [
      pos.from === null && rank ? rank : '',
      prize,
      cash === null ? value : '',
    ]
      .filter(Boolean)
      .join(': ');
    const category = (cleanText(x.category, 100) ?? '').toLowerCase();
    out.push({
      position_from: pos.from,
      position_to: pos.to,
      cash_inr: cash,
      prize_text: text || null,
      category_id: ctx.categoryIdByLabel.get(category) ?? null,
    });
  }
  return out;
}

export function shapeDocumentItems(raw: unknown) {
  const out: { kind: string; label: string | null; url: string }[] = [];
  for (const x of jsonbList(raw)) {
    const url = safeHttpUrl(x.url);
    if (!url) continue;
    const type = typeof x.type === 'string' ? x.type : '';
    out.push({
      kind: DOC_KIND[type] ?? 'circular',
      label: cleanText(x.title, 200),
      url,
    });
  }
  return out;
}

export function shapeGalleryItems(raw: unknown) {
  const out: {
    id: string;
    url: string;
    kind: 'photo';
    caption: string | null;
    credit: string | null;
    edition_year: number | null;
    is_cover: boolean;
  }[] = [];
  for (const x of jsonbList(raw)) {
    const url = safeHttpUrl(x.url);
    if (!url) continue;
    const year = Number(x.year);
    out.push({
      id: `gallery-${out.length}`,
      url,
      kind: 'photo',
      caption: cleanText(x.caption, 300),
      credit: cleanText(x.credit, 200),
      edition_year:
        Number.isInteger(year) && year >= 1900 && year <= 2100 ? year : null,
      is_cover: x.cover === true,
    });
  }
  return out;
}

export function shapeVenueExtras(raw: unknown) {
  const o = jsonbObject(raw);
  if (!o) return null;
  const out = {
    how_to_reach: cleanText(o.how_to_reach),
    parking: cleanText(o.parking),
    transport: cleanText(o.transport),
    nearest: cleanText(o.nearest),
    landmark: cleanText(o.landmark),
    lat: coord(o.lat, 90),
    lng: coord(o.lng, 180),
  };
  return Object.values(out).some((v) => v !== null) ? out : null;
}

const DOMAIN = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

export function shapeInclusionExtras(raw: unknown) {
  const o = jsonbObject(raw);
  if (!o) return null;
  const out = {
    included: textList(o.included),
    amenities: textList(o.amenities),
    excludes: textList(o.excludes),
    custom: textList(o.custom),
    amenities_other: cleanText(o.amenities_other),
    women_safety_other: cleanText(o.women_safety_other),
    size_chart_url: safeHttpUrl(o.size_chart_url),
    reel_codes: reelCodes(o.reels),
    embed_domains: textList(o.embed_domains).filter((d) => DOMAIN.test(d)),
  };
  const hasAny =
    out.included.length ||
    out.amenities.length ||
    out.excludes.length ||
    out.custom.length ||
    out.amenities_other ||
    out.women_safety_other ||
    out.size_chart_url ||
    out.reel_codes.length ||
    out.embed_domains.length;
  return hasAny ? out : null;
}

/** Only the reel's short code leaves the server, so the page builds the Instagram address itself. */
function reelCodes(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const codes = raw.map(
    (u) =>
      /^https:\/\/(?:www\.)?instagram\.com\/(?:reel|reels|p)\/([A-Za-z0-9_-]{5,40})(?:[/?]|$)/.exec(
        String(u),
      )?.[1],
  );
  return [...new Set(codes.filter((c): c is string => !!c))].slice(0, 6);
}

/** Relational rows first; jsonb items are appended unless `key` already saw them. */
export function mergeUnique<T, U = T>(
  relational: T[],
  extra: U[],
  key: (item: T | U) => string,
): (T | U)[] {
  const seen = new Set(relational.map(key));
  const merged: (T | U)[] = [...relational];
  for (const item of extra) {
    const k = key(item);
    if (seen.has(k)) continue;
    seen.add(k);
    merged.push(item);
  }
  return merged;
}

const str = (v: unknown) =>
  typeof v === 'string' || typeof v === 'number' ? String(v) : '';
const lc = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

export const DEDUPE_KEYS = {
  schedule: (i: { title?: string | null }) => lc(i.title),
  sponsors: (i: { name?: string | null }) => lc(i.name),
  awards: (i: {
    position_from?: unknown;
    position_to?: unknown;
    prize_text?: string | null;
    category_id?: unknown;
  }) =>
    `${str(i.position_from)}|${str(i.position_to)}|${lc(i.prize_text)}|${str(i.category_id)}`,
  resources: (i: { url?: string | null }) => lc(i.url),
  media: (i: { url?: string | null }) => lc(i.url),
};
