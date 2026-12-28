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
import {
  changedFields,
  dayDiff,
  dayOf,
  istToday,
  LOCKED_AFTER_SALES,
  LOCKED_LABEL,
  LOGGED_VALUES,
  needsCompletion,
  sameValue,
  withDerivedStatus,
} from './event-lifecycle.logic';
import type { EarlyBirdDto, FaqDto } from './event-page/event-page.dto';
import {
  isMissingColumn,
  mapCategory,
  mapEventFields,
  PENDING_EVENT_COLUMNS,
  priceRange,
  withoutPending,
} from './event-page/event-page.logic';
import { cleanCourses, type Course } from './event-page/course.logic';
import { writeAudit } from './verification/audit-log';

const COLUMNS =
  'id, slug, event_name, sport_type, status, start_date, end_date, city, state, venue, description, refund_policy, waiver_text, contact_email, contact_phone, ticketing_mode, registration_url, publication_status, published_at, price_min_inr, price_max_inr, visibility, event_categories(id, label, price_inr, capacity, slots_taken, sort_order, is_active)';

const EVENT_BASE =
  'id, slug, status, event_name, sport_type, start_date, end_date, city, state, venue, description, refund_policy, waiver_text, contact_email, publication_status, published_at, price_min_inr, price_max_inr';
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
/** The columns an organiser owns, for copying an event: no ids, slug, source, status or generated columns. */
export const COPY_EVENT_COLUMNS = `event_name, sport_type, start_date, end_date, city, state, venue, description, refund_policy, waiver_text, contact_email, price_min_inr, price_max_inr, distance_options, ${EVENT_PAGE_LIVE}`;
export const COPY_PENDING_COLUMNS = PENDING_EVENT_COLUMNS.join(', ');
export const COPY_CATEGORY_COLUMNS = CATEGORY_COLUMNS.replace('id, ', '');
const FAQS = 'event_faqs(id, question, answer, sort_order)';
const LIVE_SELECT = `${EVENT_BASE}, ${EVENT_PAGE_LIVE}, event_categories(${CATEGORY_COLUMNS}), ${FAQS}`;
const FULL_SELECT = `${EVENT_BASE}, ${EVENT_PAGE_LIVE}, ${PENDING_EVENT_COLUMNS.join(', ')}, event_categories(${CATEGORY_COLUMNS}), ${FAQS}`;

interface DbError {
  code: string;
  message: string;
}

interface CardRef {
  id: string;
  label: string;
}

interface CardRow extends CardRef {
  price_inr: number;
  capacity: number | null;
  slots_taken: number | null;
  [column: string]: unknown;
}

export interface EventRow {
  id: string;
  publication_status: string;
  [column: string]: unknown;
}

/** A seat is held, or money was taken, in these ticket states. Cancelled and refunded tickets do not count. */
const ACTIVE_TICKETS = [
  'reserved',
  'confirmed',
  'checked_in',
  'no_show',
  'transferred',
];
const PAID_TICKETS = ['confirmed', 'checked_in', 'no_show', 'transferred'];
const CHECK_VIOLATION = '23514';
const BAD_INPUT_CODES = new Set([
  CHECK_VIOLATION,
  '23505',
  '23502',
  '22P02',
  '22007',
  '22008',
]);

const SLUG_TAKEN =
  'That event link is already used by another event. Choose a different one.';
/** The unique index on events.slug refused the write. */
const isSlugClash = (error: DbError | null) =>
  error?.code === '23505' && /slug/i.test(error.message);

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

  /** Archived (deleted) events are left out. Events past their last day are returned as completed. */
  async list(organizerId: string): Promise<EventRow[]> {
    const run = (select: string) =>
      this.supabase.client
        .from('events')
        .select(select)
        .eq('organizer_id', organizerId)
        .neq('publication_status', 'archived')
        .order('start_date', { ascending: false });
    let { data, error } = await run(COLUMNS);
    // The is_active column of ticket types is not there yet: list without it.
    if (isMissingColumn(error)) {
      ({ data, error } = await run(COLUMNS.replace(', is_active)', ')')));
    }
    if (error) this.fail('list', error);
    const raw: unknown = data ?? [];
    const rows = (raw as EventRow[]).map((r) => this.activeCards(r));
    const today = istToday();
    await this.persistCompleted(
      organizerId,
      rows.filter((r) => needsCompletion(r, today)).map((r) => r.id),
    );
    return rows.map((r) => withDerivedStatus(r, today));
  }

  /** Ticket types that were removed (is_active = false) are not part of the event any more. */
  private activeCards(row: EventRow): EventRow {
    const cards = row.event_categories;
    if (!Array.isArray(cards)) return row;
    return {
      ...row,
      event_categories: (cards as { is_active?: boolean }[]).filter(
        (c) => c.is_active !== false,
      ),
    };
  }

  /**
   * No scheduler runs here, so an event that has passed its last day is marked completed the next time its organiser looks
   * (lazy, best effort): selling stops because the registration service refuses a completed event.
   */
  private async persistCompleted(organizerId: string, ids: string[]) {
    if (ids.length === 0) return;
    const { error } = await this.supabase.client
      .from('events')
      .update({ status: 'completed' })
      .in('id', ids)
      .eq('organizer_id', organizerId)
      .in('status', ['upcoming', 'closed']);
    if (error) this.logger.warn(`auto-complete -> ${error.code}`);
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
    let { data, error } = await run(`${FULL_SELECT}, courses`);
    // Only the courses column is missing: keep every other section (pending SQL 20261230000011).
    if (isMissingColumn(error) && /courses/.test(error?.message ?? '')) {
      ({ data, error } = await run(FULL_SELECT));
    }
    if (isMissingColumn(error)) {
      this.warnPending(error);
      ({ data, error } = await run(LIVE_SELECT));
    }
    if (error) this.fail('get', error);
    if (!data) throw new NotFoundException('Event not found');
    const raw: unknown = data;
    const row = this.activeCards(raw as EventRow);
    const today = istToday();
    if (needsCompletion(row, today)) {
      await this.persistCompleted(organizerId, [row.id]);
      return withDerivedStatus(row, today);
    }
    return row;
  }

  /** Courses are written on their own, so an unapplied supabase/pending/20261230000011 only turns them off. False = no column yet. */
  private async saveCourses(
    organizerId: string,
    eventId: string,
    courses: Course[],
  ): Promise<boolean> {
    const { error } = await this.supabase.client
      .from('events')
      .update({ courses: cleanCourses(courses) })
      .eq('id', eventId)
      .eq('organizer_id', organizerId);
    if (isMissingColumn(error)) return false;
    if (error) this.fail('courses', error);
    return true;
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
    const {
      categories,
      early_bird,
      faqs,
      slug: chosenSlug,
      courses,
      ...fields
    } = dto;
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
      slug: chosenSlug || `${slugify(fields.event_name)}-${sourceId.slice(-6)}`,
      distance_options: categories.map((c) => c.label),
      ...priceRange(categories),
      ticketing_mode: mapped.row.ticketing_mode ?? 'platform',
      publication_status: 'draft',
    };
    const written = await this.writeWithRetry(row, (r) =>
      this.supabase.client.from('events').insert(r).select('id').single(),
    );
    if (isSlugClash(written.error)) throw new ConflictException(SLUG_TAKEN);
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
    if (!failure && faqs?.length) failure = await this.insertFaqs(id, faqs);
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
    if (
      courses?.length &&
      !(await this.saveCourses(organizerId, id, courses))
    ) {
      unsaved.push('courses');
    }
    return unsaved.length ? { id, unsaved_fields: unsaved } : { id };
  }

  /**
   * A draft takes every field. A published event takes the safe ones straight away (description, venue, contact, images,
   * links, FAQs, schedule, ticket prices before any sale, capacity, descriptions) and refuses the unsafe ones with a plain
   * message: another sport, a new date without confirmation, a ticket type that already has registrations. Every change to
   * a published event is written to the audit log.
   */
  async update(
    organizerId: string,
    eventId: string,
    dto: UpdateEventDto,
    userId?: string,
  ): Promise<EventRow & { unsaved_fields?: string[] }> {
    const current = await this.editable(organizerId, eventId);
    if (Object.keys(dto).length === 0) {
      throw new BadRequestException('Nothing to change');
    }
    const live = current.publication_status === 'published';
    const {
      categories,
      early_bird,
      faqs,
      removed_category_ids,
      confirm_date_change,
      slug,
      courses,
      ...fields
    } = dto;
    const cards = (current.event_categories as CardRow[] | undefined) ?? [];
    const removed = removed_category_ids ?? [];
    this.checkWindows(fields);
    if (early_bird) {
      this.checkEarlyBird(
        early_bird,
        this.finalLabels(
          cards.filter((c) => !removed.includes(c.id)),
          categories,
        ),
      );
    }
    if (live) {
      this.assertLiveFields(current, fields, confirm_date_change === true);
      await this.assertLiveCards(cards, categories);
    }
    const toRemove = await this.assertRemovable(
      cards,
      categories,
      removed,
      live,
    );

    const mapped = mapEventFields(fields);
    let unsaved = [...mapped.unsupported];
    if (slug && slug !== current.slug) mapped.row.slug = slug;
    const touched = changedFields(current, mapped.row);

    if (Object.keys(mapped.row).length > 0) {
      const written = await this.writeWithRetry(mapped.row, (r) =>
        this.supabase.client
          .from('events')
          .update(r)
          .eq('id', eventId)
          .eq('organizer_id', organizerId)
          .eq('publication_status', current.publication_status),
      );
      if (isSlugClash(written.error)) throw new ConflictException(SLUG_TAKEN);
      if (written.error) this.fail('update', written.error);
      unsaved = [...unsaved, ...written.dropped];
    }
    if (
      courses &&
      JSON.stringify(cleanCourses(courses)) !==
        JSON.stringify(
          cleanCourses((current.courses as Course[] | undefined) ?? []),
        )
    ) {
      if (await this.saveCourses(organizerId, eventId, courses)) {
        touched.push('courses');
      } else if (courses.length) unsaved.push('courses');
    }
    if (faqs) {
      await this.replaceFaqs(eventId, faqs);
      touched.push('faqs');
    }
    if (categories) {
      await this.saveCategories(eventId, categories, cards.length);
      touched.push('ticket_types');
    }
    if (toRemove.length > 0) {
      unsaved = [...unsaved, ...(await this.deactivate(eventId, toRemove))];
      touched.push('ticket_types_removed');
    }
    if (categories || toRemove.length > 0) {
      await this.refreshRange(organizerId, eventId);
    }
    if (early_bird) {
      await this.replaceTiers(early_bird, await this.categoryIds(eventId));
      touched.push('early_bird');
    }
    if (live && userId && touched.length > 0) {
      await this.logChange(organizerId, userId, current, mapped.row, touched);
    }
    const fresh = await this.get(organizerId, eventId);
    const dropped = [...new Set(unsaved)];
    return dropped.length ? { ...fresh, unsaved_fields: dropped } : fresh;
  }

  /** Draft or published. Anything else says why in plain words. */
  private async editable(organizerId: string, eventId: string) {
    const event = await this.get(organizerId, eventId);
    if (event.publication_status === 'archived') {
      throw new ConflictException(
        'This event was deleted and cannot be changed',
      );
    }
    if (event.status === 'cancelled') {
      throw new ConflictException('A cancelled event cannot be changed');
    }
    return event;
  }

  /** The change log entry for an edit of a published event: the fields that changed, and small before and after values. */
  private async logChange(
    organizerId: string,
    userId: string,
    before: EventRow,
    row: Record<string, unknown>,
    touched: string[],
  ) {
    const values: Record<string, { from: unknown; to: unknown }> = {};
    for (const key of LOGGED_VALUES) {
      if (key in row && !sameValue(before[key], row[key])) {
        values[key] = { from: before[key] ?? null, to: row[key] ?? null };
      }
    }
    await writeAudit(this.supabase, {
      organizerId,
      eventId: before.id,
      actorUserId: userId,
      action: 'event.update',
      entityType: 'event',
      entityId: before.id,
      summary: `Edited a live event: ${touched.slice(0, 8).join(', ')}`,
      changes: { fields: touched, values },
    });
  }

  /** Fields a live event refuses, each with the reason in plain words. Throws 409; a bad date range is a 400. */
  private assertLiveFields(
    current: EventRow,
    fields: Record<string, unknown>,
    confirmed: boolean,
  ) {
    if (
      fields.sport_type !== undefined &&
      fields.sport_type !== current.sport_type
    ) {
      throw new ConflictException(
        'The sport of a published event cannot be changed. Create a new event for the other sport.',
      );
    }
    const sold = this.sold(current);
    if (
      typeof fields.ticketing_mode === 'string' &&
      fields.ticketing_mode !== current.ticketing_mode &&
      sold > 0
    ) {
      throw new ConflictException(
        `${sold} people have already registered, so registration cannot move to a different system`,
      );
    }
    const start = dayOf(fields.start_date) || dayOf(current.start_date);
    const end = dayOf(fields.end_date) || dayOf(current.end_date) || start;
    if (start && end && end < start) {
      throw new BadRequestException('The event cannot end before it starts');
    }
    const moved =
      (fields.start_date !== undefined &&
        dayOf(fields.start_date) !== dayOf(current.start_date)) ||
      (fields.end_date !== undefined &&
        dayOf(fields.end_date) !==
          (dayOf(current.end_date) || dayOf(current.start_date)));
    if (moved && !confirmed) {
      const days = Math.max(
        Math.abs(dayDiff(dayOf(current.start_date), start)),
        Math.abs(
          dayDiff(dayOf(current.end_date) || dayOf(current.start_date), end),
        ),
      );
      throw new ConflictException(
        `Changing the date of a published event needs your confirmation (it moves by ${days} day${days === 1 ? '' : 's'}). People who registered will see the new date. To tell them it moved, use Postpone instead.`,
      );
    }
  }

  private sold(current: EventRow): number {
    const cards = (current.event_categories as CardRow[] | undefined) ?? [];
    return cards.reduce((sum, c) => sum + (c.slots_taken ?? 0), 0);
  }

  /** Ticket types of a live event: capacity never below what is taken, who may register never changes after a sale, no price change once paid. */
  private async assertLiveCards(cards: CardRow[], edits?: CategoryDto[]) {
    for (const edit of edits ?? []) {
      const card = edit.id ? cards.find((c) => c.id === edit.id) : undefined;
      if (!card) continue;
      const taken = card.slots_taken ?? 0;
      if (typeof edit.capacity === 'number' && edit.capacity < taken) {
        throw new BadRequestException(
          `"${card.label}" already has ${taken} places taken, so its capacity cannot be lower than that`,
        );
      }
      if (taken > 0) {
        for (const key of LOCKED_AFTER_SALES) {
          const sent = (edit as unknown as Record<string, unknown>)[key];
          if (sent === undefined) continue;
          const saved = (card as Record<string, unknown>)[key];
          const same =
            key === 'gender'
              ? (sent || 'open') === (saved || 'open')
              : key === 'ticket_kind'
                ? (sent === 'addon' ? 'add_on' : sent) === saved
                : sameValue(saved, sent);
          if (!same) {
            throw new ConflictException(
              `"${card.label}" already has registrations, so its ${LOCKED_LABEL[key]} cannot change. Add a new ticket type instead.`,
            );
          }
        }
      }
      if (edit.price_inr !== card.price_inr) {
        const paid = await this.countTickets(card.id, PAID_TICKETS, true);
        if (paid > 0) {
          throw new ConflictException(
            `${paid} paid ticket${paid === 1 ? '' : 's'} already exist for "${card.label}" at ₹${card.price_inr}. Change its price from the Tickets tab, where the reason is recorded.`,
          );
        }
      }
    }
  }

  /**
   * The ticket types named in `removed`: each must belong to this event and have no registrations. A published event keeps at
   * least one ticket type. Returns the ones to switch off.
   */
  private async assertRemovable(
    cards: CardRow[],
    edits: CategoryDto[] | undefined,
    removed: string[],
    live: boolean,
  ): Promise<CardRow[]> {
    if (removed.length === 0) return [];
    const targets: CardRow[] = [];
    for (const id of new Set(removed)) {
      const card = cards.find((c) => c.id === id);
      if (!card) throw new NotFoundException('Ticket type not found');
      if (edits?.some((e) => e.id === id)) {
        throw new BadRequestException(
          `"${card.label}" cannot be edited and removed in the same save`,
        );
      }
      const held = await this.countTickets(id, ACTIVE_TICKETS);
      if (held > 0 || (card.slots_taken ?? 0) > 0) {
        throw new ConflictException(
          `"${card.label}" already has ${Math.max(held, card.slots_taken ?? 0)} registration${held === 1 ? '' : 's'}, so it cannot be removed. Hide it or pause sales for it instead.`,
        );
      }
      targets.push(card);
    }
    const added = (edits ?? []).filter((e) => !e.id).length;
    if (live && cards.length - targets.length + added < 1) {
      throw new BadRequestException(
        'A published event needs at least one ticket type',
      );
    }
    return targets;
  }

  /** Soft removal: is_active = false and hidden, so the public page stops showing it at once. Returns fields that could not be saved. */
  private async deactivate(
    eventId: string,
    cards: CardRow[],
  ): Promise<string[]> {
    const ids = cards.map((c) => c.id);
    const first = await this.supabase.client
      .from('event_categories')
      .update({ is_active: false, is_hidden: true })
      .in('id', ids)
      .eq('event_id', eventId);
    if (!isMissingColumn(first.error)) {
      if (first.error) this.fail('remove ticket type', first.error);
      return [];
    }
    // The is_active column is not there yet: hide the ticket types instead.
    this.warnPending(first.error);
    const hidden = await this.supabase.client
      .from('event_categories')
      .update({ is_hidden: true })
      .in('id', ids)
      .eq('event_id', eventId);
    if (hidden.error) this.fail('remove ticket type', hidden.error);
    return ['ticket_type_removal'];
  }

  private async countTickets(
    categoryId: string,
    statuses: string[],
    pricedOnly = false,
  ): Promise<number> {
    let q = this.supabase.client
      .from('tickets')
      .select('id', { count: 'exact', head: true })
      .eq('category_id', categoryId)
      .in('status', statuses);
    if (pricedOnly) q = q.gt('price_inr', 0);
    const { count, error } = await q;
    if (error) this.fail('count tickets', error);
    return count ?? 0;
  }

  private async insertFaqs(
    eventId: string,
    faqs: FaqDto[],
  ): Promise<DbError | null> {
    if (faqs.length === 0) return null;
    const { error } = await this.supabase.client.from('event_faqs').insert(
      faqs.map((f, index) => ({
        event_id: eventId,
        question: f.question,
        answer: f.answer,
        sort_order: index,
      })),
    );
    return error;
  }

  /** The list replaces the saved FAQs: new rows first, then the old ones go, so a rejected insert keeps what was there. */
  private async replaceFaqs(eventId: string, faqs: FaqDto[]) {
    const old = await this.supabase.client
      .from('event_faqs')
      .select('id')
      .eq('event_id', eventId);
    if (old.error) this.fail('faqs', old.error);
    const oldIds = ((old.data ?? []) as { id: string }[]).map((r) => r.id);
    const failed = await this.insertFaqs(eventId, faqs);
    if (failed) this.fail('faqs', failed);
    if (oldIds.length > 0) {
      const del = await this.supabase.client
        .from('event_faqs')
        .delete()
        .in('id', oldIds);
      if (del.error) this.fail('faqs', del.error);
    }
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

  /** Cards with an id are edited (only inside this event); cards without one are added. Removal is separate (deactivate). */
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
        if (error?.code === '23505') {
          // A ticket type removed earlier still holds its name: bring it back with the new values.
          if (await this.reactivate(eventId, row)) continue;
        }
        if (error) this.fail('add category', error);
      }
    }
  }

  private async reactivate(
    eventId: string,
    row: Record<string, unknown>,
  ): Promise<boolean> {
    const { data, error } = await this.supabase.client
      .from('event_categories')
      .update({ ...row, is_active: true })
      .eq('event_id', eventId)
      .eq('label', row.label as string)
      .eq('is_active', false)
      .select('id');
    if (error) return false;
    return ((data ?? []) as unknown[]).length > 0;
  }

  private async refreshRange(organizerId: string, eventId: string) {
    const load = (select: string) =>
      this.supabase.client
        .from('event_categories')
        .select(select)
        .eq('event_id', eventId)
        .order('sort_order', { ascending: true });
    let { data, error } = await load('label, price_inr, is_active');
    if (isMissingColumn(error))
      ({ data, error } = await load('label, price_inr'));
    if (error) this.fail('categories', error);
    const cards = (
      (data ?? []) as unknown as {
        label: string;
        price_inr: number;
        is_active?: boolean;
      }[]
    ).filter((c) => c.is_active !== false);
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
