import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsObject,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  Validate,
  ValidateIf,
  ValidateNested,
  ValidatorConstraint,
  type ValidatorConstraintInterface,
} from 'class-validator';
import { DifficultyLevel } from '@prisma/client';

/** Skips validation only when the field is absent; null is still rejected. */
export const Optional = () => ValidateIf((_, value) => value !== undefined);
/** Like Optional, but null is also accepted: null (or an empty value) clears an optional number or time column. */
export const Clearable = () =>
  ValidateIf((_, value) => value !== undefined && value !== null);
export const trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

/** Calendar date, never a timestamp: events do not shift with the viewer's timezone. */
export const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
/** Calendar date, or empty to clear the column. */
export const DATE_OR_EMPTY = /^$|^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
/** 24-hour wall-clock time, no timezone. */
export const CLOCK = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
/** Wall-clock time, or empty to clear the column. */
export const CLOCK_OR_EMPTY = /^$|^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
/** http(s) link, or empty to clear the field. Data URLs are rejected: upload the image first. */
export const URL_OR_EMPTY = /^$|^https?:\/\/[^\s"'<>]+\.[^\s"'<>]+$/i;

const url = () => [
  Optional(),
  IsString(),
  MaxLength(500),
  Matches(URL_OR_EMPTY, { message: '$property must be an http(s) link' }),
];
const apply =
  (decorators: PropertyDecorator[]): PropertyDecorator =>
  (target, key) =>
    decorators.forEach((d) => d(target, key));
/** http(s) link field (or empty string to clear). */
export const Url = () => apply(url());

@ValidatorConstraint({ name: 'sportDetails', async: false })
class SportDetails implements ValidatorConstraintInterface {
  validate(value: unknown) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return false;
    }
    const entries = Object.entries(value as Record<string, unknown>);
    return (
      entries.length <= 40 &&
      entries.every(
        ([k, v]) =>
          k.length <= 60 &&
          (typeof v === 'boolean' ||
            (typeof v === 'number' && Number.isFinite(v)) ||
            (typeof v === 'string' && v.length <= 500) ||
            (Array.isArray(v) &&
              v.length <= 30 &&
              v.every((x) => typeof x === 'string' && x.length <= 200))),
      )
    );
  }
  defaultMessage() {
    return '$property must be an object of strings, numbers, booleans or string lists';
  }
}
/** `sport_details` jsonb: keys per sport (see FORMAT_INPUTS in the frontend), flat values only. */
export const IsSportDetails = () => Validate(SportDetails);

const stringList = (maxItems: number, maxLen: number) =>
  apply([
    IsArray(),
    ArrayMaxSize(maxItems),
    IsString({ each: true }),
    MaxLength(maxLen, { each: true }),
  ]);

/* ------------------------------ list sections ------------------------------ */

export class ScheduleItemDto {
  /** ISO date, or "Day 2" while the event has no date yet. */
  @IsString() @MaxLength(20) day!: string;
  @IsString() @MaxLength(8) time!: string;
  @trim() @IsString() @Length(1, 160) title!: string;
  @Optional() @IsString() @MaxLength(1000) detail?: string;
}

export class SponsorDto {
  @trim() @IsString() @Length(1, 120) name!: string;
  @Optional() @IsString() @MaxLength(30) tier?: string;
  @Url() logo_url?: string;
  @Url() url?: string;
}

export class PrizeDto {
  @Optional() @IsString() @MaxLength(60) rank?: string;
  @Optional() @IsString() @MaxLength(80) category?: string;
  @Optional() @IsString() @MaxLength(300) prize?: string;
  /** Cash value in rupees, free text as typed ("10,000"). */
  @Optional() @IsString() @MaxLength(30) value?: string;
}

export const DOC_TYPES = [
  'handbook',
  'map',
  'waiver',
  'rulebook',
  'entryList',
] as const;
export class DocumentDto {
  @IsIn(DOC_TYPES) type!: (typeof DOC_TYPES)[number];
  @Optional() @IsString() @MaxLength(160) title?: string;
  @Url() url!: string;
}

export class GalleryItemDto {
  @IsString()
  @MaxLength(500)
  @Matches(/^https?:\/\/[^\s"'<>]+$/i, {
    message: 'url must be an http(s) link',
  })
  url!: string;
  @Optional() @IsString() @MaxLength(300) caption?: string;
  @Optional() @IsString() @MaxLength(160) credit?: string;
  @Optional() @IsString() @MaxLength(4) year?: string;
  @Optional() @IsBoolean() cover?: boolean;
}

export class FaqDto {
  @trim() @IsString() @Length(1, 300) question!: string;
  @trim() @IsString() @Length(1, 4000) answer!: string;
}

export class AidStationDto {
  @Optional() @IsString() @MaxLength(10) km?: string;
  @Optional() @IsString() @MaxLength(120) name?: string;
  @Optional() @stringList(20, 40) services?: string[];
}

export class VenueExtrasDto {
  @Optional() @IsString() @MaxLength(2000) how_to_reach?: string;
  @Optional() @IsString() @MaxLength(1000) parking?: string;
  @Optional() @IsString() @MaxLength(1000) transport?: string;
  @Optional() @IsString() @MaxLength(300) nearest?: string;
  @Optional() @IsString() @MaxLength(300) landmark?: string;
  @Optional() @IsString() @MaxLength(20) lat?: string;
  @Optional() @IsString() @MaxLength(20) lng?: string;
}

export const REEL_URL =
  /^https:\/\/(www\.)?instagram\.com\/(reel|reels|p)\/[A-Za-z0-9_-]{5,40}\/?(\?[^\s"'<>]*)?$/;

export class InclusionExtrasDto {
  @Optional() @stringList(30, 80) included?: string[];
  @Optional() @stringList(30, 80) amenities?: string[];
  @Optional() @stringList(30, 80) excludes?: string[];
  @Optional() @stringList(30, 120) custom?: string[];
  @Url() size_chart_url?: string;
  @Optional()
  @IsArray()
  @ArrayMaxSize(6)
  @Matches(REEL_URL, { each: true, message: 'Use Instagram reel links' })
  reels?: string[];
  /** Websites allowed to frame the event's widget; none means any website. */
  @Optional()
  @IsArray()
  @ArrayMaxSize(10)
  @Matches(/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/, {
    each: true,
    message: 'Write each website as a domain such as example.com',
  })
  embed_domains?: string[];
}

export class EarlyBirdDto {
  /** Label of the category (ticket type) the price belongs to. */
  @IsString() @Length(1, 60) category_label!: string;
  @Optional() @IsString() @MaxLength(60) label?: string;
  @IsInt() @Min(0) @Max(10_000_000) price_inr!: number;
  @Optional() @Matches(DATE) valid_from?: string;
  @Matches(DATE) valid_until!: string;
}

/**
 * Landing-page fields shared by create and update. snake_case, one name per live `events` column unless
 * noted. An empty string clears an optional text or link column. Fields marked (pending) need the SQL in
 * supabase/pending/*_event_page_fields.sql; until it is applied the API saves the rest and lists them in
 * `unsaved_fields`.
 */
export class EventPageFieldsDto {
  @Optional() @IsString() @MaxLength(140) tagline?: string;
  @Clearable() @Matches(CLOCK_OR_EMPTY) start_time?: string | null;
  @Clearable() @Matches(CLOCK_OR_EMPTY) end_time?: string | null;
  @Clearable() @Matches(CLOCK_OR_EMPTY) reporting_time?: string | null;
  @Clearable() @IsEnum(DifficultyLevel) difficulty?: DifficultyLevel | null;
  @Optional() @IsString() @MaxLength(80) terrain?: string;
  @Clearable() @IsInt() @Min(0) @Max(20000) elevation_gain_m?: number | null;
  @Clearable() @IsInt() @Min(0) @Max(9000) altitude_m?: number | null;

  // media
  @Url() poster_url?: string;
  @Url() banner_url?: string;
  @Url() social_share_image_url?: string;
  @Optional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => GalleryItemDto)
  gallery_items?: GalleryItemDto[]; // (pending)

  // registration, kit collection and certificate windows: calendar days, stored as timestamptz (see WINDOW_COLUMNS)
  @Optional() @Matches(DATE_OR_EMPTY) registration_opens_on?: string; // -> registration_opens_at
  @Optional() @Matches(DATE_OR_EMPTY) registration_closes_on?: string; // -> registration_closes_at
  @Optional() @Matches(DATE_OR_EMPTY) kit_collection_opens_on?: string; // -> bib_expo_opens_at
  @Optional() @Matches(DATE_OR_EMPTY) kit_collection_closes_on?: string; // -> bib_expo_closes_at
  @Optional() @Matches(DATE_OR_EMPTY) certificate_available_on?: string; // -> certificate_available_at
  @Optional() @Matches(DATE_OR_EMPTY) changes_allowed_on?: string; // -> changes_allowed_until

  // ticketing
  @Optional() @IsIn(['platform', 'external', 'none']) ticketing_mode?:
    'platform' | 'external' | 'none';
  @Url() external_registration_url?: string; // -> events.registration_url
  @Optional() @IsIn(['inclusive', 'exclusive']) tax_mode?: string;
  @Optional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(40)
  gst_rate?: number;
  @Optional() @IsBoolean() waitlist_enabled?: boolean;
  @Optional() @IsBoolean() closes_when_sold_out?: boolean;
  @Clearable() @IsInt() @Min(1) @Max(50) max_tickets_per_order?: number | null;
  @Optional() @IsIn(['buyer', 'organizer']) fee_paid_by?: string;
  @Optional() @IsIn(['public', 'unlisted', 'private']) visibility?: string;
  @Optional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => EarlyBirdDto)
  early_bird?: EarlyBirdDto[]; // -> event_price_tiers

  // description and policies (sanitised rich text)
  @Optional() @IsString() @MaxLength(3000) transfer_policy?: string;
  @Optional() @IsString() @MaxLength(3000) deferral_policy?: string;
  @Optional() @IsString() @MaxLength(3000) cancellation_policy?: string;
  @Optional() @IsString() @MaxLength(20000) terms_text?: string;
  @Optional() @IsISO8601() changes_allowed_until?: string;
  @Optional() @IsBoolean() kit_collection_mandatory?: boolean;
  @Optional() @IsBoolean() race_day_collection?: boolean;

  // schedule, course, venue
  @Optional()
  @IsArray()
  @ArrayMaxSize(60)
  @ValidateNested({ each: true })
  @Type(() => ScheduleItemDto)
  schedule_items?: ScheduleItemDto[]; // (pending)
  @Url() gpx_url?: string;
  @Url() course_map_url?: string;
  @Optional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => AidStationDto)
  aid_stations?: AidStationDto[];
  @Optional() @IsString() @MaxLength(300) address_line?: string;
  @Optional() @Matches(/^$|^[1-9][0-9]{5}$/) pincode?: string;
  @Optional() @IsString() @MaxLength(3000) venue_notes?: string;
  @Optional()
  @IsObject()
  @ValidateNested()
  @Type(() => VenueExtrasDto)
  venue_extras?: VenueExtrasDto; // (pending)

  // contact and links
  @Optional() @Matches(/^$|^[+0-9()\-\s]{7,20}$/) contact_phone?: string;
  @Url() whatsapp_url?: string;
  @Url() website_url?: string;
  @Url() instagram_url?: string;
  @Url() facebook_url?: string;
  @Url() youtube_url?: string;
  @Url() x_url?: string;
  @Url() linkedin_url?: string;
  @Url() strava_url?: string;
  @Optional() @IsString() @MaxLength(60) hashtag?: string;
  @Url() news_url?: string;

  // inclusions, safety, gear
  @Optional() @stringList(30, 40) amenities?: string[];
  @Optional() @stringList(30, 40) women_safety?: string[];
  @Optional() @stringList(40, 100) mandatory_gear?: string[];
  @Optional() @stringList(40, 100) recommended_gear?: string[];
  @Optional() @IsString() @MaxLength(300) fitness_requirement?: string;
  @Optional() @IsString() @MaxLength(5000) safety_info?: string;
  @Optional()
  @IsObject()
  @ValidateNested()
  @Type(() => InclusionExtrasDto)
  inclusion_extras?: InclusionExtrasDto; // (pending)

  // badges
  @Optional() @IsBoolean() is_certified?: boolean;
  @Optional() @IsString() @MaxLength(200) certifying_body?: string;
  @Optional() @IsBoolean() is_chip_timed?: boolean;
  @Optional() @IsString() @MaxLength(200) timing_partner?: string;
  @Clearable() @IsInt() @Min(1) @Max(1000) edition_number?: number | null;
  @Optional() @IsString() @MaxLength(200) sanction_reference?: string;
  @Optional() @IsString() @MaxLength(200) sponsorship_contact?: string;

  // format details per sport
  @Optional() @IsSportDetails() sport_details?: Record<string, unknown>;

  // prizes, sponsors, documents
  @Optional()
  @IsArray()
  @ArrayMaxSize(40)
  @ValidateNested({ each: true })
  @Type(() => PrizeDto)
  prize_items?: PrizeDto[]; // (pending)
  @Optional()
  @IsArray()
  @ArrayMaxSize(40)
  @ValidateNested({ each: true })
  @Type(() => SponsorDto)
  sponsor_items?: SponsorDto[]; // (pending)
  @Optional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => DocumentDto)
  document_items?: DocumentDto[]; // (pending)

  /** Questions and answers for the event page (event_faqs). The list replaces the saved ones; an empty list clears them. */
  @Optional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => FaqDto)
  faqs?: FaqDto[];

  // SEO
  @Optional() @IsString() @MaxLength(70) seo_title?: string;
  @Optional() @IsString() @MaxLength(200) seo_description?: string;
  @Optional() @IsString() @MaxLength(300) seo_keywords?: string;
  @Optional() @IsBoolean() noindex?: boolean;
  @Optional() @Matches(/^$|^[0-9]{5,20}$/) meta_pixel_id?: string;
}
