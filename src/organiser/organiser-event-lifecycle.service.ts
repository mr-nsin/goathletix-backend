import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { SupabaseService } from '../supabase.service';
import { CancelEventDto, PostponeEventDto } from './dto/lifecycle.dto';
import { addDays, dayDiff, dayOf, istToday } from './event-lifecycle.logic';
import { isMissingColumn } from './event-page/event-page.logic';
import {
  COPY_CATEGORY_COLUMNS,
  COPY_EVENT_COLUMNS,
  COPY_PENDING_COLUMNS,
  OrganiserEventsService,
  type EventRow,
} from './organiser-events.service';
import { writeAudit } from './verification/audit-log';

interface DbError {
  code?: string;
  message: string;
}

/** Ticket states that hold a seat or took money. */
const ACTIVE_TICKETS = [
  'reserved',
  'confirmed',
  'checked_in',
  'no_show',
  'transferred',
];
/** Columns that exist only once supabase/pending/20261218000003_event_lifecycle.sql is applied. */
const LIFECYCLE_COLUMNS = [
  'cancel_reason',
  'cancelled_at',
  'original_start_date',
  'sales_open_when_postponed',
] as const;

const slugify = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'event';

/**
 * What an organiser can do to an event once it exists: take it down, pause or resume sales, cancel, postpone, copy it,
 * delete a draft. Money is never moved here: cancelling does not refund anyone (refunds are handled by hand).
 */
@Injectable()
export class OrganiserEventLifecycleService {
  private readonly logger = new Logger(OrganiserEventLifecycleService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly events: OrganiserEventsService,
  ) {}

  /** Back to draft, only while nobody has registered. Otherwise the answer is to pause sales. */
  async unpublish(organizerId: string, userId: string, eventId: string) {
    const event = await this.events.get(organizerId, eventId);
    if (event.publication_status !== 'published') {
      throw new ConflictException('Only a published event can be unpublished');
    }
    const people = await this.registrations(eventId);
    if (people > 0) {
      throw new ConflictException(
        `${people} ${people === 1 ? 'person has' : 'people have'} registered, so this event cannot go back to draft. Pause sales instead.`,
      );
    }
    await this.write(organizerId, eventId, { publication_status: 'draft' });
    await this.audit(organizerId, userId, eventId, 'event.unpublish', {
      summary: 'Took the event back to draft',
    });
    return this.events.get(organizerId, eventId);
  }

  /** Stops new registrations without hiding the event: status 'closed'. */
  async pauseSales(organizerId: string, userId: string, eventId: string) {
    const event = await this.published(organizerId, eventId);
    if (event.status === 'closed') return event;
    this.assertOpen(event, 'pause sales for');
    await this.write(organizerId, eventId, { status: 'closed' });
    await this.setRegistrationOpen(eventId, false);
    await this.audit(organizerId, userId, eventId, 'event.pause', {
      summary: 'Paused ticket sales',
    });
    return this.events.get(organizerId, eventId);
  }

  /** Reopens a paused or postponed event for sale. A cancelled or completed event cannot be reopened. */
  async resumeSales(organizerId: string, userId: string, eventId: string) {
    const event = await this.published(organizerId, eventId);
    if (event.status === 'upcoming') return event;
    this.assertOpen(event, 'resume sales for');
    await this.write(organizerId, eventId, { status: 'upcoming' });
    await this.setRegistrationOpen(eventId, true);
    await this.audit(organizerId, userId, eventId, 'event.resume', {
      summary: 'Resumed ticket sales',
    });
    return this.events.get(organizerId, eventId);
  }

  /**
   * Status 'cancelled': sales stop and the public page says so. A reason is required. Refunds are NOT processed here: the
   * answer says how many registrations are affected so the organiser can refund them by hand.
   */
  async cancel(
    organizerId: string,
    userId: string,
    eventId: string,
    dto: CancelEventDto,
  ) {
    const event = await this.published(organizerId, eventId);
    if (event.status === 'cancelled') {
      throw new ConflictException('This event is already cancelled');
    }
    if (event.status === 'completed') {
      throw new ConflictException(
        'An event that has finished cannot be cancelled',
      );
    }
    const reason = dto.reason.trim();
    if (reason.length < 5) {
      throw new BadRequestException('Give a reason of at least 5 characters');
    }
    const dropped = await this.write(
      organizerId,
      eventId,
      {
        status: 'cancelled',
        cancel_reason: reason,
        cancelled_at: new Date().toISOString(),
      },
      LIFECYCLE_COLUMNS,
    );
    await this.setRegistrationOpen(eventId, false);
    const affected = await this.registrations(eventId);
    await this.audit(organizerId, userId, eventId, 'event.cancel', {
      summary: 'Cancelled the event',
      changes: { reason, registrations: affected },
    });
    return {
      ...(await this.events.get(organizerId, eventId)),
      registrations_affected: affected,
      refunds_note:
        'Nothing was refunded automatically. Refund the registrations yourself; the participants list shows who paid.',
      ...(dropped.length ? { unsaved_fields: dropped } : {}),
    };
  }

  /**
   * Moves the event to a new date and marks it postponed. Selling stops unless `keep_sales_open`. The old date is kept in
   * the audit log (and in original_start_date once the pending SQL is applied).
   */
  async postpone(
    organizerId: string,
    userId: string,
    eventId: string,
    dto: PostponeEventDto,
  ) {
    const event = await this.published(organizerId, eventId);
    this.assertOpen(event, 'postpone');
    const oldStart = dayOf(event.start_date);
    const oldEnd = dayOf(event.end_date) || oldStart;
    if (dto.new_start_date < istToday()) {
      throw new BadRequestException('The new date cannot be in the past');
    }
    const newEnd =
      dto.new_end_date ??
      addDays(dto.new_start_date, Math.max(0, dayDiff(oldStart, oldEnd)));
    if (newEnd < dto.new_start_date) {
      throw new BadRequestException('The event cannot end before it starts');
    }
    const keepOpen = dto.keep_sales_open === true;
    const dropped = await this.write(
      organizerId,
      eventId,
      {
        status: 'postponed',
        start_date: dto.new_start_date,
        end_date: newEnd,
        original_start_date: oldStart || null,
        sales_open_when_postponed: keepOpen,
      },
      LIFECYCLE_COLUMNS,
    );
    await this.setRegistrationOpen(eventId, keepOpen);
    await this.audit(organizerId, userId, eventId, 'event.postpone', {
      summary: `Postponed from ${oldStart} to ${dto.new_start_date}`,
      changes: {
        from: { start_date: oldStart, end_date: oldEnd },
        to: { start_date: dto.new_start_date, end_date: newEnd },
        reason: dto.reason?.trim() || null,
        sales_open: keepOpen,
      },
    });
    const unsaved = keepOpen
      ? dropped
      : dropped.filter((d) => d !== 'sales_open_when_postponed');
    return {
      ...(await this.events.get(organizerId, eventId)),
      ...(unsaved.length ? { unsaved_fields: unsaved } : {}),
    };
  }

  /**
   * A new draft with the same fields, ticket types, early-bird prices, questions and settings, titled "(copy)". No
   * registrations, no ticket sales carried over, nothing published.
   */
  async duplicate(organizerId: string, userId: string, eventId: string) {
    const source = await this.fullEvent(organizerId, eventId);
    const name = `${String(source.event_name)} (copy)`.slice(0, 160);
    const sourceId = `organiser_${randomUUID()}`;
    const row: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(source)) {
      if (key !== 'event_categories' && key !== 'event_faqs') {
        row[key] = value;
      }
    }
    Object.assign(row, {
      event_name: name,
      organizer_id: organizerId,
      created_by: userId,
      source_id: sourceId,
      md5_payload_hash: createHash('md5').update(sourceId).digest('hex'),
      slug: `${slugify(name)}-${sourceId.slice(-6)}`,
      publication_status: 'draft',
      status: 'upcoming',
    });
    const created = await this.insertEvent(row);
    const newId = created.id;
    const failures: string[] = [];
    try {
      await this.copyCategories(source, newId);
      await this.copyFaqs(source, newId);
    } catch (error) {
      // Several requests, no transaction: take the half-made copy back out.
      await this.supabase.client
        .from('events')
        .delete()
        .eq('id', newId)
        .eq('organizer_id', organizerId);
      throw error;
    }
    for (const table of ['event_form_fields', 'event_settings']) {
      if (!(await this.copyRows(table, eventId, newId))) failures.push(table);
    }
    await this.audit(organizerId, userId, newId, 'event.duplicate', {
      summary: `Copied "${String(source.event_name)}"`,
      changes: { from_event: eventId },
    });
    return {
      id: newId,
      ...(failures.length
        ? {
            notes: [
              `The copy was made, but these were not copied and need setting up again: ${failures.map((f) => f.replace(/_/g, ' ')).join(', ')}.`,
            ],
          }
        : {}),
    };
  }

  /** A draft with no registrations. Soft: the event is archived, not erased, and no longer listed. */
  async remove(organizerId: string, userId: string, eventId: string) {
    const event = await this.events.get(organizerId, eventId);
    if (event.publication_status !== 'draft') {
      throw new ConflictException(
        'Only a draft can be deleted. Unpublish or cancel a published event instead.',
      );
    }
    const people = await this.registrations(eventId);
    if (people > 0) {
      throw new ConflictException(
        'This draft already has registrations, so it cannot be deleted',
      );
    }
    // deleted_at feeds the recycle bin's 30 day window; it is skipped until the pending SQL is applied.
    await this.write(
      organizerId,
      eventId,
      { publication_status: 'archived', deleted_at: new Date().toISOString() },
      ['deleted_at'],
    );
    await this.audit(organizerId, userId, eventId, 'event.delete', {
      summary: `Deleted the draft "${String(event.event_name)}"`,
    });
    return { id: eventId, deleted: true };
  }

  /* ------------------------------ helpers ------------------------------ */

  private async published(organizerId: string, eventId: string) {
    const event = await this.events.get(organizerId, eventId);
    if (event.publication_status !== 'published') {
      throw new ConflictException('This event is not published');
    }
    return event;
  }

  private assertOpen(event: EventRow, verb: string) {
    if (event.status === 'cancelled') {
      throw new ConflictException(`A cancelled event: you cannot ${verb} it`);
    }
    if (event.status === 'completed') {
      throw new ConflictException(
        `This event has finished: you cannot ${verb} it`,
      );
    }
  }

  /** Registrations holding a seat or paid, for the event. */
  private async registrations(eventId: string): Promise<number> {
    const { count, error } = await this.supabase.client
      .from('tickets')
      .select('id', { count: 'exact', head: true })
      .eq('event_id', eventId)
      .in('status', ACTIVE_TICKETS);
    if (error) this.fail('count registrations', error);
    return count ?? 0;
  }

  /**
   * Updates the event row, scoped to the organiser. When it names a column that is not there yet, retries without the
   * `optional` ones and returns their names.
   */
  private async write(
    organizerId: string,
    eventId: string,
    patch: Record<string, unknown>,
    optional: readonly string[] = [],
  ): Promise<string[]> {
    const run = (row: Record<string, unknown>) =>
      this.supabase.client
        .from('events')
        .update(row)
        .eq('id', eventId)
        .eq('organizer_id', organizerId);
    const first = await run(patch);
    if (!first.error) return [];
    if (isMissingColumn(first.error)) {
      const rest = { ...patch };
      const dropped = optional.filter((k) => k in rest);
      for (const key of dropped) delete rest[key];
      if (dropped.length > 0) {
        this.logger.warn(
          'lifecycle columns missing (apply supabase/pending/20261218000003_event_lifecycle.sql)',
        );
        const second = await run(rest);
        if (second.error) this.fail('update event', second.error);
        return dropped;
      }
    }
    this.fail('update event', first.error);
  }

  /**
   * The registration switch the sale rules read (event_settings.registration_open), so that sales stop at once whatever the
   * status check is. Best effort: the status itself is already saved.
   */
  private async setRegistrationOpen(eventId: string, open: boolean) {
    const { error } = await this.supabase.client
      .from('event_settings')
      .upsert(
        { event_id: eventId, registration_open: open },
        { onConflict: 'event_id' },
      );
    if (error) {
      this.logger.warn(`registration switch -> ${error.code ?? 'error'}`);
    }
  }

  private audit(
    organizerId: string,
    userId: string,
    eventId: string,
    action: string,
    entry: { summary: string; changes?: Record<string, unknown> },
  ) {
    return writeAudit(this.supabase, {
      organizerId,
      eventId,
      actorUserId: userId,
      action,
      entityType: 'event',
      entityId: eventId,
      summary: entry.summary,
      changes: entry.changes,
    });
  }

  private async fullEvent(organizerId: string, eventId: string) {
    const children = `event_categories(${COPY_CATEGORY_COLUMNS}, event_price_tiers(label, price_inr, valid_from, valid_until)), event_faqs(question, answer, sort_order)`;
    const run = (columns: string) =>
      this.supabase.client
        .from('events')
        .select(`${columns}, ${children}`)
        .eq('id', eventId)
        .eq('organizer_id', organizerId)
        .maybeSingle();
    let { data, error } = await run(
      `${COPY_EVENT_COLUMNS}, ${COPY_PENDING_COLUMNS}, courses`,
    );
    // Only the drawn courses are missing (pending SQL 20261230000011): copy everything else.
    if (isMissingColumn(error) && /courses/.test(error?.message ?? ''))
      ({ data, error } = await run(
        `${COPY_EVENT_COLUMNS}, ${COPY_PENDING_COLUMNS}`,
      ));
    // The event page columns are not applied yet: copy without them.
    if (isMissingColumn(error))
      ({ data, error } = await run(COPY_EVENT_COLUMNS));
    if (error) this.fail('load event', error);
    if (!data) throw new NotFoundException('Event not found');
    return data as unknown as Record<string, unknown>;
  }

  private async insertEvent(row: Record<string, unknown>) {
    const { data, error } = await this.supabase.client
      .from('events')
      .insert(row)
      .select('id')
      .single();
    if (error) this.fail('copy event', error);
    const created: unknown = data;
    return created as { id: string };
  }

  private async copyCategories(source: Record<string, unknown>, newId: string) {
    const cards =
      (source.event_categories as Record<string, unknown>[] | undefined) ?? [];
    const live = cards
      .filter((c) => c.is_active !== false)
      .sort((a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0));
    if (live.length === 0) return;
    const rows = live.map((c) => {
      const { event_price_tiers: _tiers, ...rest } = c;
      void _tiers;
      return { ...rest, event_id: newId, slots_taken: 0 };
    });
    const { data, error } = await this.supabase.client
      .from('event_categories')
      .insert(rows)
      .select('id, label');
    if (error) this.fail('copy ticket types', error);
    const idOf = new Map(
      ((data ?? []) as unknown as { id: string; label: string }[]).map((r) => [
        r.label,
        r.id,
      ]),
    );
    const tiers = live.flatMap((c) =>
      (
        (c.event_price_tiers as Record<string, unknown>[] | undefined) ?? []
      ).map((t) => ({
        category_id: idOf.get(String(c.label)),
        label: t.label,
        price_inr: t.price_inr,
        valid_from: t.valid_from ?? null,
        valid_until: t.valid_until,
      })),
    );
    if (tiers.length === 0) return;
    const failed = await this.supabase.client
      .from('event_price_tiers')
      .insert(tiers);
    if (failed.error) this.fail('copy early-bird prices', failed.error);
  }

  private async copyFaqs(source: Record<string, unknown>, newId: string) {
    const faqs =
      (source.event_faqs as Record<string, unknown>[] | undefined) ?? [];
    if (faqs.length === 0) return;
    const { error } = await this.supabase.client.from('event_faqs').insert(
      faqs.map((f) => ({
        event_id: newId,
        question: f.question,
        answer: f.answer,
        sort_order: f.sort_order ?? 0,
      })),
    );
    if (error) this.fail('copy FAQs', error);
  }

  /** Best effort copy of a table keyed by event_id (questions, settings). False when it could not be copied. */
  private async copyRows(table: string, from: string, to: string) {
    try {
      const { data, error } = await this.supabase.client
        .from(table)
        .select('*')
        .eq('event_id', from);
      if (error) return false;
      const rows = (data ?? []) as unknown as Record<string, unknown>[];
      if (rows.length === 0) return true;
      const copy = rows.map((r) => {
        const { id: _id, created_at: _c, updated_at: _u, ...rest } = r;
        void [_id, _c, _u];
        return { ...rest, event_id: to };
      });
      const res = await this.supabase.client.from(table).insert(copy);
      if (res.error) {
        this.logger.warn(`copy ${table} -> ${res.error.code ?? 'error'}`);
        return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  private fail(action: string, error: DbError): never {
    this.logger.error(`${action} -> ${error.code ?? ''}: ${error.message}`);
    throw new InternalServerErrorException('Could not complete the request');
  }
}
