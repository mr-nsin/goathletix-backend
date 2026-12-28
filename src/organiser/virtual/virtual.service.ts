import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { isIsoDate, istToday } from '../../registrations/registrations.logic';
import { SupabaseService } from '../../supabase.service';
import {
  assertEvent,
  failWith,
  isMissing,
  notSetUp,
} from '../growth/growth.shared';
import { parseGuestToken } from '../registrations-admin/guest-tickets.service';
import { writeAudit } from '../verification/audit-log';
import type { ActivityDecisionDto, SubmitActivityDto } from './virtual.dto';

const COLUMNS =
  'id, event_id, ticket_id, distance_m, duration_ms, activity_date, proof_url, status, review_note, reviewed_at, result_id, created_at';
const LIVE_TICKET = ['confirmed', 'checked_in'];

interface TicketRow {
  id: string;
  event_id: string;
  status: string;
  attendee_name: string;
  bib_number: string | null;
  category: { label: string } | null;
  event: {
    is_virtual: boolean | null;
    start_date: string | null;
    end_date: string | null;
    status: string | null;
  } | null;
}

const TICKET_COLUMNS =
  'id, event_id, status, attendee_name, bib_number, category:event_categories(label), event:events(is_virtual, start_date, end_date, status)';

interface Activity {
  id: string;
  event_id: string;
  ticket_id: string;
  distance_m: number;
  duration_ms: number;
  status: 'pending' | 'approved' | 'rejected';
  result_id: string | null;
}

/** Why an activity date is not accepted, or null. Dates are YYYY-MM-DD strings, never parsed as times. */
export function activityDateProblem(
  date: string,
  start: string | null,
  end: string | null,
  today: string,
): string | null {
  if (!isIsoDate(date)) return 'Enter a real date';
  if (date > today) return 'The activity date cannot be in the future';
  const from = start?.slice(0, 10) ?? null;
  const to = (end ?? start)?.slice(0, 10) ?? null;
  if (from && date < from)
    return `The activity must be on or after ${from}, when the event starts`;
  if (to && date > to)
    return `The activity must be on or before ${to}, when the event ends`;
  return null;
}

/**
 * Virtual events: a ticket holder sends one activity (distance, time, date, proof link), the organiser
 * approves or rejects it, and an approved one becomes a row on the existing results page.
 */
@Injectable()
export class VirtualService {
  private readonly logger = new Logger(VirtualService.name);

  constructor(private readonly supabase: SupabaseService) {}

  // ---- participant: signed-in holder, or the holder of the ticket's QR link

  async mine(userId: string, ticketId: string) {
    return this.view(await this.ownTicket(userId, ticketId));
  }

  async submitMine(userId: string, ticketId: string, dto: SubmitActivityDto) {
    return this.submit(await this.ownTicket(userId, ticketId), dto);
  }

  async guest(token: string) {
    return this.view(await this.guestTicket(token));
  }

  async submitGuest(token: string, dto: SubmitActivityDto) {
    return this.submit(await this.guestTicket(token), dto);
  }

  private async ownTicket(userId: string, ticketId: string) {
    const { data, error } = await this.supabase.client
      .from('tickets')
      .select(TICKET_COLUMNS)
      .eq('id', ticketId)
      .or(`buyer_id.eq.${userId},attendee_user_id.eq.${userId}`)
      .maybeSingle();
    if (error) failWith(this.logger, 'load your ticket', error);
    if (!data) throw new NotFoundException('Entry not found');
    return data as unknown as TicketRow;
  }

  private async guestTicket(raw: string) {
    const token = parseGuestToken(raw);
    if (!token) throw new NotFoundException('Ticket not found');
    const { data, error } = await this.supabase.client
      .from('tickets')
      .select(TICKET_COLUMNS)
      .eq('qr_token', token)
      .maybeSingle();
    if (error) failWith(this.logger, 'load your ticket', error);
    if (!data) throw new NotFoundException('Ticket not found');
    return data as unknown as TicketRow;
  }

  /** What the ticket page shows. `is_virtual: false` means the page shows nothing. */
  private async view(ticket: TicketRow) {
    const off = {
      is_virtual: false,
      can_submit: false,
      activity: null,
      start_date: null,
      end_date: null,
    };
    if (!ticket.event?.is_virtual) return off;
    const { data, error } = await this.supabase.client
      .from('virtual_activities')
      .select(
        'distance_m, duration_ms, activity_date, proof_url, status, review_note, created_at',
      )
      .eq('ticket_id', ticket.id)
      .order('created_at', { ascending: false })
      .limit(1);
    if (error) {
      // Not set up yet: stay quiet on the ticket page.
      if (isMissing(error)) return off;
      failWith(this.logger, 'load your activity', error);
    }
    const last = ((data ?? []) as unknown as { status: string }[])[0] ?? null;
    const today = istToday();
    const start = ticket.event.start_date?.slice(0, 10) ?? null;
    return {
      is_virtual: true,
      can_submit:
        LIVE_TICKET.includes(ticket.status) &&
        ticket.event.status !== 'cancelled' &&
        (!start || start <= today) &&
        (!last || last.status === 'rejected'),
      activity: last,
      start_date: start,
      end_date: ticket.event.end_date?.slice(0, 10) ?? start,
    };
  }

  private async submit(ticket: TicketRow, dto: SubmitActivityDto) {
    const ev = ticket.event;
    if (!ev?.is_virtual)
      throw new BadRequestException('This is not a virtual event');
    if (!LIVE_TICKET.includes(ticket.status))
      throw new ConflictException('This ticket is not active');
    if (ev.status === 'cancelled')
      throw new ConflictException('This event was cancelled');
    const problem = activityDateProblem(
      dto.activityDate,
      ev.start_date,
      ev.end_date,
      istToday(),
    );
    if (problem) throw new BadRequestException(problem);
    const { error } = await this.supabase.client
      .from('virtual_activities')
      .insert({
        event_id: ticket.event_id,
        ticket_id: ticket.id,
        distance_m: dto.distanceM,
        duration_ms: dto.durationMs,
        activity_date: dto.activityDate,
        proof_url: dto.proofUrl,
      });
    if (error?.code === '23505')
      throw new ConflictException('You have already sent your activity');
    if (error) failWith(this.logger, 'save your activity', error);
    return this.view(ticket);
  }

  // ---- organiser

  async list(organizerId: string, eventId: string) {
    await assertEvent(this.supabase, this.logger, organizerId, eventId);
    const ev = await this.supabase.client
      .from('events')
      .select('is_virtual')
      .eq('id', eventId)
      .eq('organizer_id', organizerId)
      .maybeSingle();
    if (ev.error) failWith(this.logger, 'load the event', ev.error);
    const isVirtual = Boolean(
      (ev.data as { is_virtual?: boolean } | null)?.is_virtual,
    );
    const { data, error } = await this.supabase.client
      .from('virtual_activities')
      .select(`${COLUMNS}, ticket:tickets(attendee_name, bib_number)`)
      .eq('event_id', eventId)
      .order('created_at', { ascending: false })
      .limit(1000);
    if (error) {
      if (isMissing(error))
        return { is_virtual: isVirtual, data: [], setup_needed: true };
      failWith(this.logger, 'load activities', error);
    }
    return { is_virtual: isVirtual, data: data ?? [], setup_needed: false };
  }

  async setVirtual(
    organizerId: string,
    userId: string,
    eventId: string,
    isVirtual: boolean,
  ) {
    await assertEvent(this.supabase, this.logger, organizerId, eventId);
    const { error } = await this.supabase.client
      .from('events')
      .update({ is_virtual: isVirtual })
      .eq('id', eventId)
      .eq('organizer_id', organizerId);
    if (error) failWith(this.logger, 'save the event', error);
    await writeAudit(this.supabase, {
      organizerId,
      eventId,
      actorUserId: userId,
      action: 'virtual.settings',
      entityType: 'event',
      entityId: eventId,
      summary: isVirtual ? 'Marked as a virtual event' : 'Marked as in person',
    });
    return { is_virtual: isVirtual };
  }

  /** Approve or reject. Rejecting an already approved activity also removes its result. */
  async decide(
    organizerId: string,
    userId: string,
    eventId: string,
    activityId: string,
    dto: ActivityDecisionDto,
  ) {
    await assertEvent(this.supabase, this.logger, organizerId, eventId);
    const found = await this.supabase.client
      .from('virtual_activities')
      .select(COLUMNS)
      .eq('id', activityId)
      .eq('event_id', eventId)
      .maybeSingle();
    if (found.error) failWith(this.logger, 'load the activity', found.error);
    const activity = found.data as unknown as Activity | null;
    if (!activity) throw new NotFoundException('Activity not found');
    const approve = dto.decision === 'approve';
    if (
      activity.status === 'rejected' ||
      (approve && activity.status === 'approved')
    )
      throw new ConflictException('This activity was already reviewed');

    // The status filter makes one reviewer win when two decide at once.
    const claimed = await this.supabase.client
      .from('virtual_activities')
      .update({
        status: approve ? 'approved' : 'rejected',
        review_note: dto.note || null,
        reviewed_by: userId,
        reviewed_at: new Date().toISOString(),
        ...(approve ? {} : { result_id: null }),
      })
      .eq('id', activityId)
      .eq('event_id', eventId)
      .eq('status', activity.status)
      .select('id');
    if (claimed.error) failWith(this.logger, 'save the review', claimed.error);
    if (((claimed.data ?? []) as unknown[]).length === 0)
      throw new ConflictException('This activity was already reviewed');

    if (approve) {
      try {
        await this.publishResult(eventId, activity);
      } catch (err) {
        await this.supabase.client
          .from('virtual_activities')
          .update({ status: 'pending', reviewed_by: null, reviewed_at: null })
          .eq('id', activityId)
          .eq('event_id', eventId);
        throw err;
      }
    } else if (activity.result_id) {
      const removed = await this.supabase.client
        .from('events_results')
        .delete()
        .eq('id', activity.result_id)
        .eq('event_id', eventId);
      if (removed.error)
        failWith(this.logger, 'remove the result', removed.error);
    }
    await writeAudit(this.supabase, {
      organizerId,
      eventId,
      actorUserId: userId,
      action: approve ? 'virtual.approve' : 'virtual.reject',
      entityType: 'virtual_activity',
      entityId: activityId,
      summary: approve ? 'Approved an activity' : 'Rejected an activity',
    });
    return { id: activityId, status: approve ? 'approved' : 'rejected' };
  }

  private async publishResult(eventId: string, activity: Activity) {
    const t = await this.supabase.client
      .from('tickets')
      .select(
        'attendee_name, bib_number, status, category:event_categories(label)',
      )
      .eq('id', activity.ticket_id)
      .eq('event_id', eventId)
      .maybeSingle();
    if (t.error) failWith(this.logger, 'load the ticket', t.error);
    const ticket = t.data as unknown as TicketRow | null;
    if (!ticket || !LIVE_TICKET.includes(ticket.status))
      throw new ConflictException('The ticket is no longer active');
    const km = Number((activity.distance_m / 1000).toFixed(2));
    const row = {
      event_id: eventId,
      ticket_id: activity.ticket_id,
      bib: ticket.bib_number,
      attendee_name: ticket.attendee_name,
      category: ticket.category?.label ?? `${km} km`,
      finish_time_ms: activity.duration_ms,
      status: 'finished',
    };
    const inserted = await this.supabase.client
      .from('events_results')
      .insert(row)
      .select('id')
      .single();
    if (inserted.error?.code === '23505')
      throw new ConflictException(
        'A result with this number already exists. Delete it in Results first',
      );
    if (inserted.error) {
      if (isMissing(inserted.error)) throw notSetUp();
      failWith(this.logger, 'save the result', inserted.error);
    }
    const linked = await this.supabase.client
      .from('virtual_activities')
      .update({ result_id: inserted.data.id })
      .eq('id', activity.id)
      .eq('event_id', eventId);
    if (linked.error)
      this.logger.error(`link result -> ${linked.error.message}`);
  }
}
