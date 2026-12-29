import { sanitiseRichText } from './sanitise-rich';

/**
 * Columns that only exist once supabase/pending/*_event_page_fields.sql is applied. Everything else the
 * mapper writes is a live column (migrations up to 0041). Field name = column name.
 */
export const PENDING_EVENT_COLUMNS = [
  'schedule_items',
  'sponsor_items',
  'prize_items',
  'document_items',
  'gallery_items',
  'venue_extras',
  'inclusion_extras',
] as const;

type Row = Record<string, unknown>;

/** Text columns stored as typed; '' clears to null. */
const PLAIN_TEXT = [
  'tagline',
  'terrain',
  'address_line',
  'pincode',
  'venue_notes',
  'contact_phone',
  'hashtag',
  'fitness_requirement',
  'safety_info',
  'certifying_body',
  'timing_partner',
  'sanction_reference',
  'sponsorship_contact',
  'seo_title',
  'seo_description',
  'seo_keywords',
  'meta_pixel_id',
  'start_time',
  'end_time',
  'reporting_time',
  'changes_allowed_until',
  'whatsapp_url',
  'website_url',
  'instagram_url',
  'facebook_url',
  'youtube_url',
  'x_url',
  'linkedin_url',
  'strava_url',
  'news_url',
  'poster_url',
  'banner_url',
  'social_share_image_url',
  'gpx_url',
  'course_map_url',
] as const;

/** Light rich text: sanitised server-side. */
const RICH_TEXT = [
  'description',
  'refund_policy',
  'transfer_policy',
  'deferral_policy',
  'cancellation_policy',
  'terms_text',
] as const;

/** Copied as is (already validated). */
const PASSTHROUGH = [
  'event_name',
  'sport_type',
  'start_date',
  'end_date',
  'city',
  'state',
  'venue',
  'waiver_text',
  'contact_email',
  'difficulty',
  'elevation_gain_m',
  'altitude_m',
  'tax_mode',
  'gst_rate',
  'waitlist_enabled',
  'closes_when_sold_out',
  'max_tickets_per_order',
  'fee_paid_by',
  'visibility',
  'kit_collection_mandatory',
  'race_day_collection',
  'mandatory_gear',
  'recommended_gear',
  'is_certified',
  'is_chip_timed',
  'edition_number',
  'sport_details',
  'noindex',
] as const;

/**
 * Calendar day -> timestamptz columns. The organiser picks a day, not an instant: a window opens at 06:00 IST and
 * closes at 23:59:59 IST of its day. Both are the same calendar day in UTC, so the frontend can read the day back by
 * splitting the returned string (`.split('T')[0]`) with no timezone shift.
 */
export const WINDOW_COLUMNS: readonly [string, string, 'start' | 'end'][] = [
  ['registration_opens_on', 'registration_opens_at', 'start'],
  ['registration_closes_on', 'registration_closes_at', 'end'],
  ['kit_collection_opens_on', 'bib_expo_opens_at', 'start'],
  ['kit_collection_closes_on', 'bib_expo_closes_at', 'end'],
  ['certificate_available_on', 'certificate_available_at', 'start'],
  ['changes_allowed_on', 'changes_allowed_until', 'end'],
];
export const dayToTimestamp = (day: string, edge: 'start' | 'end') =>
  `${day}${edge === 'start' ? 'T06:00:00+05:30' : 'T23:59:59+05:30'}`;

const AMENITY_DB = new Set([
  'parking',
  'baggage_counter',
  'changing_rooms',
  'toilets',
  'hydration',
  'medical',
  'pacers',
  'photography',
  'live_tracking',
  'timing_chip',
  'finisher_medal',
  'tshirt',
  'breakfast',
  'shuttle',
  'wheelchair_access',
  'creche',
]);
/** Form slug -> DB slug where the names differ. */
const AMENITY_ALIAS: Record<string, string> = {
  baggage: 'baggage_counter',
  washrooms: 'toilets',
};
const WOMEN_SAFETY_DB = new Set([
  'female_medics',
  'female_marshals',
  'female_volunteers',
  'women_only_wave',
  'women_only_category',
  'same_gender_tents',
  'separate_changing',
  'women_helpline',
  'well_lit_route',
  'safe_transport',
]);
const DOC_DB = new Set([
  'govt_id',
  'federation_id',
  'medical_certificate',
  'qualifying_proof',
  'school_id',
  'parental_consent',
  'club_letter',
  'photo',
]);
/** Form slug -> DB slug. emergency_contact_form has no DB equivalent and is dropped. */
const DOC_ALIAS: Record<string, string> = {
  photo_id: 'govt_id',
  age_proof: 'govt_id',
  guardian_consent: 'parental_consent',
};
const TICKET_KIND_ALIAS: Record<string, string> = { addon: 'add_on' };

const clean = (value: unknown) =>
  typeof value === 'string' ? value.trim() || null : value;
/** Trimmed string or number as text; anything else is empty. */
const text = (v: unknown) =>
  typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '';
const unique = <T>(list: T[]) => [...new Set(list)];

/** Maps form slugs onto a database vocabulary; returns what stuck and what had no equivalent. */
export function mapVocabulary(
  values: string[],
  allowed: Set<string>,
  alias: Record<string, string> = {},
): { kept: string[]; other: string[] } {
  const kept: string[] = [];
  const other: string[] = [];
  for (const raw of values) {
    const slug = alias[raw] ?? raw;
    (allowed.has(slug) ? kept : other).push(allowed.has(slug) ? slug : raw);
  }
  return { kept: unique(kept), other: unique(other) };
}

export interface MappedEvent {
  row: Row;
  /** Form fields that cannot be stored at all (no column, no pending column). */
  unsupported: string[];
}

/** Event-level DTO fields -> `events` columns. Only keys present in `fields` appear in the row. */
export function mapEventFields(fields: Row): MappedEvent {
  const row: Row = {};
  const unsupported: string[] = [];
  const has = (key: string) => fields[key] !== undefined;

  for (const key of PASSTHROUGH) if (has(key)) row[key] = fields[key];
  for (const key of PLAIN_TEXT) if (has(key)) row[key] = clean(fields[key]);
  for (const key of RICH_TEXT) {
    if (has(key)) row[key] = clean(sanitiseRichText(String(fields[key])));
  }

  if (has('external_registration_url')) {
    row.registration_url = clean(fields.external_registration_url);
  }
  if (fields.ticketing_mode === 'none') {
    // The live CHECK only allows platform or external: keep the current mode and say so.
    unsupported.push('ticketing_mode');
  } else if (has('ticketing_mode')) {
    row.ticketing_mode = fields.ticketing_mode;
  }

  for (const [key, column, edge] of WINDOW_COLUMNS) {
    if (!has(key)) continue;
    const day = String(fields[key]).trim();
    row[column] = day ? dayToTimestamp(day, edge) : null;
  }

  const extras: Row | null = has('inclusion_extras')
    ? { ...(fields.inclusion_extras as Row) }
    : null;
  if (has('amenities')) {
    const { kept, other } = mapVocabulary(
      fields.amenities as string[],
      AMENITY_DB,
      AMENITY_ALIAS,
    );
    row.amenities = kept;
    if (extras && other.length) extras.amenities_other = other;
  }
  if (has('women_safety')) {
    const { kept, other } = mapVocabulary(
      fields.women_safety as string[],
      WOMEN_SAFETY_DB,
    );
    row.women_safety = kept;
    if (extras && other.length) extras.women_safety_other = other;
  }
  if (extras) row.inclusion_extras = extras;

  if (has('aid_stations')) {
    row.aid_stations = (fields.aid_stations as Row[])
      .filter((a) => text(a.name) || text(a.km))
      .map((a) => {
        const km = text(a.km);
        return {
          km: /^\d+(\.\d+)?$/.test(km) ? Number(km) : km,
          name: text(a.name),
          offers: (a.services as string[] | undefined) ?? [],
        };
      });
  }

  const lists: [string, (item: Row) => boolean][] = [
    ['schedule_items', (i) => Boolean(text(i.title))],
    ['sponsor_items', (i) => Boolean(text(i.name))],
    ['prize_items', (i) => Boolean(i.prize || i.value)],
    ['document_items', (i) => Boolean(i.url)],
    ['gallery_items', (i) => Boolean(i.url)],
  ];
  for (const [key, keep] of lists) {
    if (has(key)) row[key] = (fields[key] as Row[]).filter(keep);
  }
  if (has('venue_extras')) row.venue_extras = fields.venue_extras;
  return { row, unsupported };
}

const CATEGORY_TEXT = [
  'description',
  'qualifying_standard',
  'eligibility_notes',
  'team_composition',
  'course_map_url',
  'start_time',
  'age_as_on_date',
  'session_starts_on',
  'session_ends_on',
] as const;
const CATEGORY_PASSTHROUGH = [
  'label',
  'price_inr',
  'capacity',
  'includes',
  'excludes',
  'max_per_order',
  'is_hidden',
  'is_sold_out',
  'min_age',
  'max_age',
  'team_size_min',
  'team_size_max',
  'distance_km',
  'cutoff_minutes',
  'compare_at_price_inr',
  'deposit_inr',
  'balance_due_days',
  'is_timed',
  'sport_details',
] as const;

/** One ticket card -> `event_categories` columns (all live). */
export function mapCategory(card: Row): Row {
  const row: Row = {};
  for (const key of CATEGORY_PASSTHROUGH) {
    if (card[key] !== undefined) row[key] = card[key];
  }
  for (const key of CATEGORY_TEXT) {
    if (card[key] !== undefined) row[key] = clean(card[key]);
  }
  if (card.gender !== undefined) row.gender = card.gender || 'open';
  if (card.ticket_kind !== undefined) {
    const kind = text(card.ticket_kind);
    row.ticket_kind = TICKET_KIND_ALIAS[kind] ?? kind;
  }
  if (card.required_documents !== undefined) {
    row.required_documents = mapVocabulary(
      card.required_documents as string[],
      DOC_DB,
      DOC_ALIAS,
    ).kept;
  }
  return row;
}

/** Cheapest and dearest ticket, for the listing price range. */
export function priceRange(cards: { price_inr: number }[]) {
  const prices = cards.map((c) => c.price_inr);
  return {
    price_min_inr: Math.min(...prices),
    price_max_inr: Math.max(...prices),
  };
}

/** Postgres undefined_column, or PostgREST's "not in the schema cache" (PGRST204) for writes. */
export function isMissingColumn(error: unknown): boolean {
  const e = error as { code?: unknown; message?: unknown } | null;
  if (!e) return false;
  if (e.code === '42703' || e.code === 'PGRST204') return true;
  return (
    typeof e.message === 'string' &&
    /column .* does not exist|could not find the .* column/i.test(e.message)
  );
}

export function withoutPending(row: Row): { row: Row; dropped: string[] } {
  const rest = { ...row };
  const dropped: string[] = [];
  for (const key of PENDING_EVENT_COLUMNS) {
    if (key in rest) {
      dropped.push(key);
      delete rest[key];
    }
  }
  return { row: rest, dropped };
}
