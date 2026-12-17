import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { SupabaseService } from '../supabase.service';
import { CategoryDto, CreateEventDto, UpdateEventDto } from './dto/event.dto';
import type { EarlyBirdDto } from './event-page/event-page.dto';
import {
  isMissingColumn,
  mapCategory,
  mapEventFields,
  PENDING_EVENT_COLUMNS,
  priceRange,
  withoutPending,
} from './event-page/event-page.logic';

const COLUMNS =
  'id, slug, event_name, sport_type, start_date, end_date, city, state, venue, description, refund_policy, waiver_text, contact_email, publication_status, published_at, price_min_inr, price_max_inr, event_categories(id, label, price_inr, capacity, slots_taken, sort_order)';

const EVENT_BASE =
  'id, slug, event_name, sport_type, start_date, end_date, city, state, venue, description, refund_policy, waiver_text, contact_email, publication_status, published_at, price_min_inr, price_max_inr';
/** Live `events` columns the landing-page form writes (migrations 0014-0041). */
const EVENT_PAGE_LIVE = [
  'visibility',
  'ticketing_mode',
  'registration_url',
  'tax_mode',
  'gst_rate',
  'waitlist_enabled',
  'closes_when_sold_out',
  'max_tickets_per_order',
  'fee_paid_by',
  'tagline',
  'start_time',
  'end_time',
  'reporting_time',
  'difficulty',
  'terrain',
  'elevation_gain_m',
  'altitude_m',
  'poster_url',
  'banner_url',
  'social_share_image_url',
  'transfer_policy',
  'deferral_policy',
  'cancellation_policy',
  'terms_text',
  'changes_allowed_until',
  'kit_collection_mandatory',
  'race_day_collection',
  'gpx_url',
  'course_map_url',
  'aid_stations',
  'address_line',
  'pincode',
  'venue_notes',
  'contact_phone',
  'whatsapp_url',
  'website_url',
  'instagram_url',
  'facebook_url',
  'youtube_url',
  'x_url',
  'linkedin_url',
  'strava_url',
  'hashtag',
  'news_url',
  'amenities',
  'women_safety',
  'mandatory_gear',
  'recommended_gear',
  'fitness_requirement',
  'safety_info',
  'is_certified',
  'certifying_body',
  'is_chip_timed',
  'timing_partner',
  'edition_number',
  'sanction_reference',
  'sponsorship_contact',
  'sport_details',
  'seo_title',
  'seo_description',
  'seo_keywords',
  'noindex',
  'meta_pixel_id',
  'registration_opens_at',
  'registration_closes_at',
  'bib_expo_opens_at',
  'bib_expo_closes_at',
  'certificate_available_at',
].join(', ');
const CATEGORY_COLUMNS =
  'id, label, price_inr, capacity, slots_taken, sort_order, description, includes, excludes, max_per_order, is_hidden, is_sold_out, is_active, min_age, max_age, age_as_on_date, required_documents, qualifying_standard, team_size_min, team_size_max, eligibility_notes, gender, distance_km, start_time, cutoff_minutes, session_starts_on, session_ends_on, compare_at_price_inr, deposit_inr, balance_due_days, ticket_kind, team_composition, course_map_url, is_timed, sport_details, event_price_tiers(id, label, price_inr, valid_from, valid_until)';
const LIVE_SELECT = `${EVENT_BASE}, ${EVENT_PAGE_LIVE}, event_categories(${CATEGORY_COLUMNS})`;
const FULL_SELECT = `${EVENT_BASE}, ${EVENT_PAGE_LIVE}, ${PENDING_EVENT_COLUMNS.join(', ')}, event_categories(${CATEGORY_COLUMNS})`;

interface DbError {
  code: string;
  message: string;
}

interface CardRef {
  id: string;
  label: string;
}

export interface EventRow {
  id: string;
  publication_status: string;
  [column: string]: unknown;
}

const CHECK_VIOLATION = '23514';
const BAD_INPUT_CODES = new Set([
  CHECK_VIOLATION,
  '23505',
  '23502',
  '22P02',
  '22007',
  '22008',
]);

const slugify = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'event';

/**
 * Events as their organiser sees them, drafts included. The service key bypasses RLS, so every
 * query on `events` here is filtered by `organizer_id`; OrganiserManagerGuard has already checked
 * that the caller manages that organiser.
 */
@Injectable()
export class OrganiserEventsService {
  private readonly logger = new Logger(OrganiserEventsService.name);
  private warned = false;

  constructor(private readonly supabase: SupabaseService) {}

  async list(organizerId: string): Promise<EventRow[]> {
    const { data, error } = await this.supabase.client
      .from('events')
      .select(COLUMNS)
      .eq('organizer_id', organizerId)
      .order('start_date', { ascending: false });
    if (error) this.fail('list', error);
    const rows: unknown = data ?? [];
    return rows as EventRow[];
  }

  /**
   * One event with its ticket types and early-bird tiers. While the pending SQL is unapplied the
   * select names columns that do not exist: retry once without them (same pattern as GET /events/:id/details).
   */
  async get(organizerId: string, eventId: string): Promise<EventRow> {
    const run = (select: string) =>
      this.supabase.client
        .from('events')
        .select(select)
        .eq('id', eventId)
        .eq('organizer_id', organizerId)
        .maybeSingle();
    let { data, error } = await run(FULL_SELECT);
    if (isMissingColumn(error)) {
      this.warnPending(error);
      ({ data, error } = await run(LIVE_SELECT));
    }
    if (error) this.fail('get', error);
    if (!data) throw new NotFoundException('Event not found');
    const row: unknown = data;
    return row as EventRow;
  }

  /**
   * Always a draft: the column defaults to 'published', so the status is set explicitly. When some page
   * fields have no column yet the rest is saved and `unsaved_fields` names what was dropped.
   */
  async create(
    organizerId: string,
    userId: string,
    dto: CreateEventDto,
  ): Promise<{ id: string; unsaved_fields?: string[] }> {
    const { categories, early_bird, ...fields } = dto;
    const mapped = mapEventFields(fields);
    if (
      mapped.row.ticketing_mode === 'external' &&
      !mapped.row.registration_url
    ) {
      throw new BadRequestException(
        'A registration link is required when registration happens on your own site',
      );
    }
    this.checkWindows(fields);
    this.checkEarlyBird(early_bird, categories);
    const sourceId = `organiser_${randomUUID()}`;
    const row = {
      ...mapped.row,
      end_date: fields.end_date ?? fields.start_date,
      organizer_id: organizerId,
      created_by: userId,
      source_id: sourceId,
      md5_payload_hash: createHash('md5').update(sourceId).digest('hex'),
      slug: `${slugify(fields.event_name)}-${sourceId.slice(-6)}`,
      distance_options: categories.map((c) => c.label),
      ...priceRange(categories),
      ticketing_mode: mapped.row.ticketing_mode ?? 'platform',
      publication_status: 'draft',
    };
    const written = await this.writeWithRetry(row, (r) =>
      this.supabase.client.from('events').insert(r).select('id').single(),
    );
    if (written.error) this.fail('create', written.error);
    const created: unknown = written.data;
    const { id } = created as { id: string };

    const inserted = await this.supabase.client
      .from('event_categories')
      .insert(
        categories.map((c, index) => ({
          ...mapCategory({ ...c }),
          event_id: id,
          sort_order: index,
        })),
      )
      .select('id, label');
    let failure: DbError | null = inserted.error;
    if (!failure && early_bird?.length) {
      const ids = this.idsByLabel(inserted.data);
      failure = await this.insertTiers(early_bird, ids);
    }
    if (failure) {
      // Several requests, no transaction: take the half-made draft back out.
      const undo = await this.supabase.client
        .from('events')
        .delete()
        .eq('id', id)
        .eq('organizer_id', organizerId);
      if (undo.error) {
        this.logger.error(`orphan draft ${id} -> ${undo.error.message}`);
      }
      this.fail('create categories', failure);
    }
    const unsaved = [...new Set([...mapped.unsupported, ...written.dropped])];
    return unsaved.length ? { id, unsaved_fields: unsaved } : { id };
  }

  async update(
    organizerId: string,
    eventId: string,
    dto: UpdateEventDto,
  ): Promise<EventRow & { unsaved_fields?: string[] }> {
    const current = await this.draft(organizerId, eventId);
    if (Object.keys(dto).length === 0) {
      throw new BadRequestException('Nothing to change');
    }
    const { categories, early_bird, ...fields } = dto;
    this.checkWindows(fields);
    if (early_bird) {
      this.checkEarlyBird(
        early_bird,
        this.finalLabels(
          (current.event_categories as CardRef[] | undefined) ?? [],
          categories,
        ),
      );
    }
    const mapped = mapEventFields(fields);
    let unsaved = [...mapped.unsupported];

    if (Object.keys(mapped.row).length > 0) {
      const written = await this.writeWithRetry(mapped.row, (r) =>
        this.supabase.client
          .from('events')
          .update(r)
          .eq('id', eventId)
          .eq('organizer_id', organizerId)
          .eq('publication_status', 'draft'),
      );
      if (written.error) this.fail('update', written.error);
      unsaved = [...unsaved, ...written.dropped];
    }
    if (categories) {
      const existing =
        (current.event_categories as unknown[] | undefined) ?? [];
      await this.saveCategories(eventId, categories, existing.length);
      await this.refreshRange(organizerId, eventId);
    }
    if (early_bird) {
      await this.replaceTiers(early_bird, await this.categoryIds(eventId));
    }
    const fresh = await this.get(organizerId, eventId);
    const dropped = [...new Set(unsaved)];
    return dropped.length ? { ...fresh, unsaved_fields: dropped } : fresh;
  }

  /** The database trigger decides what a publishable event needs; its message lists what is missing. */
  async publish(organizerId: string, eventId: string): Promise<EventRow> {
    await this.draft(organizerId, eventId);
    const { error } = await this.supabase.client
      .from('events')
      .update({ publication_status: 'published' })
      .eq('id', eventId)
      .eq('organizer_id', organizerId);
    if (error?.code === CHECK_VIOLATION) {
      throw new UnprocessableEntityException(error.message);
    }
    if (error) this.fail('publish', error);
    return this.get(organizerId, eventId);
  }

  private async draft(organizerId: string, eventId: string): Promise<EventRow> {
    const event = await this.get(organizerId, eventId);
    if (event.publication_status !== 'draft') {
      throw new ConflictException('Only a draft can be changed');
    }
    return event;
  }

  /** Runs a write; if it names a column that does not exist yet, retries once without the pending ones. */
  private async writeWithRetry<T extends { error: DbError | null }>(
    row: Record<string, unknown>,
    run: (row: Record<string, unknown>) => PromiseLike<T>,
  ): Promise<T & { dropped: string[] }> {
    const first = await run(row);
    if (isMissingColumn(first.error)) {
      const { row: rest, dropped } = withoutPending(row);
      if (dropped.length > 0) {
        this.warnPending(first.error);
        return { ...(await run(rest)), dropped };
      }
    }
    return { ...first, dropped: [] };
  }

  private warnPending(error: unknown) {
    if (this.warned) return;
    this.warned = true;
    const message = (error as DbError | null)?.message ?? 'unknown';
    this.logger.warn(
      `event page columns missing (apply supabase/pending/*_event_page_fields.sql): ${message}`,
    );
  }

  /** Registration and kit collection cannot open after they close (checked when both are in the request). */
  private checkWindows(fields: Record<string, unknown>) {
    const pairs: [string, string, string][] = [
      ['registration_opens_on', 'registration_closes_on', 'Registration'],
      ['kit_collection_opens_on', 'kit_collection_closes_on', 'Kit collection'],
    ];
    for (const [from, to, name] of pairs) {
      const a = fields[from];
      const b = fields[to];
      if (typeof a === 'string' && typeof b === 'string' && a && b && a > b) {
        throw new BadRequestException(`${name} cannot open after it closes`);
      }
    }
  }

  /** Ticket-type labels after an update: existing cards, renamed or added by the cards in the request. */
  private finalLabels(existing: CardRef[], cards?: CategoryDto[]): string[] {
    const labels = new Map(existing.map((c) => [c.id, c.label]));
    let added = 0;
    for (const card of cards ?? []) {
      if (card.id && labels.has(card.id)) labels.set(card.id, card.label);
      else labels.set(`new-${added++}`, card.label);
    }
    return [...labels.values()];
  }

  /**
   * An early-bird tier needs a ticket type that exists, a price of at least 0 (the DTO) and a last day that is not
   * before its first day. Dates are compared as `YYYY-MM-DD` strings.
   */
  private checkEarlyBird(
    tiers: EarlyBirdDto[] | undefined,
    categories: ({ label: string } | string)[],
  ) {
    const labels = new Set(
      categories.map((c) => (typeof c === 'string' ? c : c.label)),
    );
    if (tiers?.some((t) => !labels.has(t.category_label))) {
      throw new BadRequestException(
        'An early-bird price names a ticket type that does not exist',
      );
    }
    if (tiers?.some((t) => t.valid_from && t.valid_until < t.valid_from)) {
      throw new BadRequestException(
        'An early-bird price cannot end before it starts',
      );
    }
  }

  private idsByLabel(rows: unknown): Map<string, string> {
    const list = (rows ?? []) as { id: string; label: string }[];
    return new Map(list.map((r) => [r.label, r.id]));
  }

  private async categoryIds(eventId: string): Promise<Map<string, string>> {
    const { data, error } = await this.supabase.client
      .from('event_categories')
      .select('id, label')
      .eq('event_id', eventId);
    if (error) this.fail('categories', error);
    return this.idsByLabel(data);
  }

  private async insertTiers(
    tiers: EarlyBirdDto[],
    ids: Map<string, string>,
  ): Promise<DbError | null> {
    const { error } = await this.supabase.client
      .from('event_price_tiers')
      .insert(
        tiers.map((t) => ({
          category_id: ids.get(t.category_label),
          label: t.label?.trim() || 'Early bird',
          price_inr: t.price_inr,
          valid_from: t.valid_from ?? null,
          valid_until: t.valid_until,
        })),
      );
    return error;
  }

  /**
   * The edit form sends the whole early-bird list: it replaces the tiers of this event's categories. The new rows go in
   * first and the old ones are removed after, so a rejected insert leaves the saved tiers as they were.
   */
  private async replaceTiers(tiers: EarlyBirdDto[], ids: Map<string, string>) {
    const categoryIds = [...ids.values()];
    if (categoryIds.length === 0) return;
    const old = await this.supabase.client
      .from('event_price_tiers')
      .select('id')
      .in('category_id', categoryIds);
    if (old.error) this.fail('early bird', old.error);
    const oldIds = ((old.data ?? []) as { id: string }[]).map((r) => r.id);
    if (tiers.length > 0) {
      const error = await this.insertTiers(tiers, ids);
      if (error) this.fail('early bird', error);
    }
    if (oldIds.length > 0) {
      const del = await this.supabase.client
        .from('event_price_tiers')
        .delete()
        .in('id', oldIds);
      if (del.error) this.fail('early bird', del.error);
    }
  }

  /** Cards with an id are edited (only inside this event); cards without one are added. Never deletes. */
  private async saveCategories(
    eventId: string,
    cards: CategoryDto[],
    existingCount: number,
  ) {
    let next = existingCount;
    for (const card of cards) {
      const { id, ...rest } = card;
      const row = mapCategory({ ...rest });
      if (id) {
        const { data, error } = await this.supabase.client
          .from('event_categories')
          .update(row)
          .eq('id', id)
          .eq('event_id', eventId)
          .select('id');
        if (error) this.fail('update category', error);
        const updated = (data ?? []) as unknown[];
        if (updated.length === 0) {
          throw new NotFoundException('Ticket type not found');
        }
      } else {
        const { error } = await this.supabase.client
          .from('event_categories')
          .insert({ ...row, event_id: eventId, sort_order: next++ });
        if (error) this.fail('add category', error);
      }
    }
  }

  private async refreshRange(organizerId: string, eventId: string) {
    const { data, error } = await this.supabase.client
      .from('event_categories')
      .select('label, price_inr')
      .eq('event_id', eventId)
      .order('sort_order', { ascending: true });
    if (error) this.fail('categories', error);
    const cards = (data ?? []) as { label: string; price_inr: number }[];
    if (cards.length === 0) return;
    const { error: failed } = await this.supabase.client
      .from('events')
      .update({
        ...priceRange(cards),
        distance_options: cards.map((c) => c.label),
      })
      .eq('id', eventId)
      .eq('organizer_id', organizerId);
    if (failed) this.fail('update', failed);
  }

  private fail(action: string, error: DbError): never {
    if (BAD_INPUT_CODES.has(error.code)) {
      throw new BadRequestException('The event details are not valid');
    }
    this.logger.error(`${action} -> ${error.code}: ${error.message}`);
    throw new InternalServerErrorException('Could not complete the request');
  }
}
