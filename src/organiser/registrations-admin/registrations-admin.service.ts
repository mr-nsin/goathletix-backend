import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
  Optional,
  NotFoundException,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { WaitlistService } from '../competitions/waitlist.service';
import { writeAudit } from '../verification/audit-log';
import { categoryFull } from './holder-tickets.service';
import {
  changesClosed,
  FIELD_LOCKED,
  lockedFields,
} from '../../registrations/changes-window';
import { confirmOrder } from '../../registrations/registration-lifecycle';
import {
  newQrToken,
  qrPayload,
  qrSvg,
} from '../../registrations/registrations.logic';
import { NotifyService } from '../../common/mail/notify.service';
import { paidForTicket } from '../../payments/refund-math';
import { isMissingColumn } from '../event-page/event-page.logic';
import { isMissing } from '../growth/growth.shared';
import type {
  CancellationsQueryDto,
  CancelTicketDto,
  ChangeRequestsQueryDto,
  DecideCancellationDto,
  DecideChangeDto,
  MoveTicketTypeDto,
  RequestCancellationDto,
  RequestChangeDto,
  TransferTicketDto,
} from './dto/registrations-admin.dto';

const CHANGE_COLUMNS =
  'id, event_id, ticket_id, kind, from_value, to_value, to_category_id, note, status, requested_by_email, decided_at, decision_note, applied_at, created_at';
const OPEN_TICKET = ['reserved', 'confirmed', 'checked_in'];

interface DbError {
  code?: string;
  message: string;
}

interface OwnedTicket {
  id: string;
  event_id: string;
  status: string;
  price_inr: number;
  discount_inr: number;
  category_id?: string;
}

/** Message fragments raised by the 0033 functions, mapped to a client answer. */
function conflictFor(message: string): string | null {
  if (message.includes('TICKET_NOT_CANCELLABLE')) {
    return 'This entry cannot be cancelled in its current state';
  }
  if (message.includes('NOTHING_TO_RESTORE')) {
    return 'There is no cancellation to restore';
  }
  if (message.includes('CHANGE_NOT_PENDING')) {
    return 'This request has already been decided';
  }
  if (message.includes('CHANGE_TARGET_MISSING')) {
    return 'This request has no target to apply';
  }
  return null;
}

/**
 * Cancellations, restores and change requests. The service key bypasses RLS, so a ticket or request
 * is always looked up through its event's organizer_id (organiser side) or through the caller's own
 * buyer / attendee id (holder side) before any RPC runs.
 */
@Injectable()
export class RegistrationsAdminService {
  private readonly logger = new Logger(RegistrationsAdminService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly waitlist: WaitlistService,
    @Optional() private readonly notify?: NotifyService,
  ) {}

  async cancel(
    organizerId: string,
    ticketId: string,
    actorId: string,
    dto: CancelTicketDto,
  ) {
    const ticket = await this.ownedTicket(organizerId, ticketId);
    const refundInr = dto.refundInr ?? 0;
    await this.assertRefundWithinPaid(ticket, refundInr);
    const rpc = await this.supabase.client.rpc('cancel_registration', {
      p_ticket: ticket.id,
      p_by: 'organizer',
      p_user: actorId,
      p_reason: dto.reason ?? null,
      p_refund_inr: refundInr,
      p_refund_note: dto.refundNote ?? null,
      p_mark_refunded: dto.markRefunded ?? false,
    });
    if (rpc.error) this.rpcFail('cancel', rpc.error);
    const data = rpc.data as string;
    await writeAudit(this.supabase, {
      organizerId,
      eventId: ticket.event_id,
      actorUserId: actorId,
      action: 'registration.cancel',
      entityType: 'ticket',
      entityId: ticket.id,
      summary: 'Entry cancelled',
      changes: { refundInr, markRefunded: dto.markRefunded ?? false },
    });
    if (ticket.category_id) {
      await this.waitlist.autoPromoteAfterCancel(
        organizerId,
        ticket.event_id,
        ticket.category_id,
      );
    }
    return { cancellationId: data };
  }

  /**
   * An organiser (owner or admin, enforced by the route guard) records that a pending entry was paid outside the site. Allowed unless
   * the event's `allow_offline_registration` setting is switched off (default on, an owner decision still pending). Only a `reserved`
   * ticket can be marked: a cancelled one (its hold ran out) must be restored first. Repeating it is refused, not applied twice.
   */
  async markPaid(
    organizerId: string,
    eventId: string,
    ticketId: string,
    actorId: string,
  ) {
    const ticket = await this.ownedTicket(organizerId, ticketId);
    if (ticket.event_id !== eventId)
      throw new NotFoundException('Entry not found');
    const settings = await this.supabase.client
      .from('event_settings')
      .select('allow_offline_registration')
      .eq('event_id', eventId)
      .maybeSingle<{ allow_offline_registration: boolean }>();
    if (settings.error) this.fail('settings', settings.error);
    if (settings.data?.allow_offline_registration === false) {
      throw new ForbiddenException(
        'Marking entries as paid is switched off for this event',
      );
    }
    if (ticket.status !== 'reserved') {
      throw new ConflictException(
        ticket.status === 'confirmed' || ticket.status === 'checked_in'
          ? 'This entry is already paid'
          : 'Only an unpaid entry can be marked as paid. Restore a cancelled entry first',
      );
    }
    const order = await this.supabase.client
      .from('tickets')
      .select('order_id')
      .eq('id', ticket.id)
      .maybeSingle<{ order_id: string }>();
    if (order.error || !order.data)
      this.fail('order', order.error ?? { message: 'no order' });
    // Money already taken online for this booking: marking it by hand would record it twice.
    const online = await this.supabase.client
      .from('payments')
      .select('id')
      .eq('order_id', order.data.order_id)
      .in('status', ['captured', 'partially_refunded'])
      .limit(1);
    if (online.error && !isMissing(online.error))
      this.fail('payment', online.error);
    if ((online.data ?? []).length > 0) {
      throw new ConflictException(
        'This booking has already been paid online. Do not collect money again',
      );
    }
    try {
      await confirmOrder(
        this.supabase.client,
        this.logger,
        order.data.order_id,
        ticket.id,
      );
    } catch (err) {
      this.logger.error(`mark paid -> ${String(err)}`);
      throw new InternalServerErrorException('Could not complete the request');
    }
    await writeAudit(this.supabase, {
      organizerId,
      eventId,
      actorUserId: actorId,
      action: 'registration.mark_paid',
      entityType: 'ticket',
      entityId: ticket.id,
      summary: 'Entry marked as paid',
      changes: {
        amountInr: Math.max(ticket.price_inr - ticket.discount_inr, 0),
      },
    });
    void this.notify?.bookingConfirmed(order.data.order_id);
    return { ticketId: ticket.id, status: 'confirmed' };
  }

  /** The ticket email again. One send per entry every two minutes. */
  async resendTicket(organizerId: string, eventId: string, ticketId: string) {
    const ticket = await this.ownedTicket(organizerId, ticketId);
    if (ticket.event_id !== eventId)
      throw new NotFoundException('Entry not found');
    if (ticket.status !== 'confirmed' && ticket.status !== 'checked_in')
      throw new ConflictException(
        'Only a confirmed entry has a ticket to send',
      );
    const recent = await this.supabase.client
      .from('notification_log')
      .select('id')
      .eq('ticket_id', ticket.id)
      .eq('kind', 'confirmation')
      .eq('status', 'sent')
      .gte('created_at', new Date(Date.now() - 120_000).toISOString())
      .limit(1);
    if (recent.error && !isMissing(recent.error))
      this.fail('message log', recent.error);
    if ((recent.data ?? []).length > 0)
      throw new ConflictException(
        'The ticket was sent a moment ago. Try again in two minutes',
      );
    const status = this.notify
      ? await this.notify.resendTicket(organizerId, ticket.id)
      : 'skipped';
    return { ticketId: ticket.id, status };
  }

  /** A refund is at most what the entry cost: ticket after discount, or with its add-ons and GST when recorded. */
  private async assertRefundWithinPaid(ticket: OwnedTicket, refundInr: number) {
    if (refundInr <= Math.max(ticket.price_inr - ticket.discount_inr, 0))
      return;
    const order = await this.supabase.client
      .from('tickets')
      .select('order_id')
      .eq('id', ticket.id)
      .maybeSingle<{ order_id: string }>();
    const paid = order.data?.order_id
      ? await paidForTicket(this.supabase, order.data.order_id, ticket.id)
      : 0;
    if (refundInr > paid)
      throw new BadRequestException(
        'Refund cannot be more than the amount paid',
      );
  }

  async restore(organizerId: string, ticketId: string, actorId: string) {
    const ticket = await this.ownedTicket(organizerId, ticketId);
    const rpc = await this.supabase.client.rpc('restore_registration', {
      p_ticket: ticket.id,
      p_user: actorId,
    });
    if (rpc.error) this.rpcFail('restore', rpc.error);
    const data = rpc.data as string;
    await writeAudit(this.supabase, {
      organizerId,
      eventId: ticket.event_id,
      actorUserId: actorId,
      action: 'registration.restore',
      entityType: 'ticket',
      entityId: ticket.id,
      summary: 'Cancellation undone',
    });
    return { cancellationId: data };
  }

  async listChangeRequests(
    organizerId: string,
    eventId: string,
    query: ChangeRequestsQueryDto,
  ) {
    await this.ownedEvent(organizerId, eventId);
    const page = query.page ?? 1;
    const limit = query.limit ?? 25;
    let request = this.supabase.client
      .from('registration_change_requests')
      .select(CHANGE_COLUMNS, { count: 'exact' })
      .eq('event_id', eventId);
    if (query.status) request = request.eq('status', query.status);
    const { data, error, count } = await request
      .order('created_at', { ascending: false })
      .range((page - 1) * limit, page * limit - 1);
    if (error) this.fail('change list', error);
    const total = count ?? 0;
    return {
      data: await this.withTicketTypeNames(data ?? []),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async decide(
    organizerId: string,
    requestId: string,
    actorId: string,
    dto: DecideChangeDto,
  ) {
    const found = await this.supabase.client
      .from('registration_change_requests')
      .select('id, event_id, events!inner(organizer_id)')
      .eq('id', requestId)
      .eq('events.organizer_id', organizerId)
      .maybeSingle<{ id: string; event_id: string }>();
    if (found.error) this.fail('change find', found.error);
    if (!found.data) throw new NotFoundException('Request not found');

    const rpc = await this.supabase.client.rpc('decide_change_request', {
      p_request: found.data.id,
      p_approve: dto.approve,
      p_user: actorId,
      p_note: dto.note ?? null,
    });
    if (rpc.error) this.rpcFail('decide', rpc.error);
    const data = rpc.data as Record<string, unknown>;
    await writeAudit(this.supabase, {
      organizerId,
      eventId: found.data.event_id,
      actorUserId: actorId,
      action: 'registration.change_decision',
      entityType: 'registration_change_request',
      entityId: found.data.id,
      summary: dto.approve ? 'Change approved' : 'Change rejected',
      changes: { approve: dto.approve },
    });
    return data;
  }

  /** A signed-in holder asks to cancel their own entry. */
  async requestCancellation(
    userId: string,
    ticketId: string,
    dto: RequestCancellationDto,
  ) {
    const ticket = await this.holderTicket(userId, ticketId);
    if (!OPEN_TICKET.includes(ticket.status)) {
      throw new ConflictException('This entry cannot be cancelled');
    }
    const { data, error } = await this.supabase.client
      .from('registration_cancellations')
      .insert({
        event_id: ticket.event_id,
        ticket_id: ticket.id,
        order_id: ticket.order_id,
        requested_by: 'participant',
        requested_by_user: userId,
        status: 'requested',
        reason: dto.reason ?? null,
      })
      .select('id')
      .single<{ id: string }>();
    if (error) {
      if (error.code === '23505') {
        throw new ConflictException('A cancellation is already in progress');
      }
      this.fail('cancellation request', error);
    }
    return { id: data?.id };
  }

  /** A signed-in holder asks for a change to their own entry. */
  async requestChange(userId: string, ticketId: string, dto: RequestChangeDto) {
    const ticket = await this.holderTicket(userId, ticketId);
    if (!OPEN_TICKET.includes(ticket.status)) {
      throw new ConflictException('This entry cannot be changed');
    }
    await this.assertChangesAllowed(ticket.event_id);
    if (
      (await lockedFields(this.supabase.client, ticket.event_id)).includes(
        dto.kind,
      )
    )
      throw new ForbiddenException(FIELD_LOCKED);
    if (dto.kind === 'ticket_type' && !dto.toCategoryId) {
      throw new BadRequestException('toCategoryId is required');
    }
    if (dto.kind === 'division' && !dto.toDivisionId) {
      throw new BadRequestException('toDivisionId is required');
    }
    if (dto.toCategoryId) {
      await this.sameEvent('event_categories', dto.toCategoryId, ticket);
      if (dto.kind === 'ticket_type') {
        await this.assertNotFull(dto.toCategoryId);
      }
    }
    if (dto.toDivisionId) {
      await this.sameEvent('event_divisions', dto.toDivisionId, ticket);
    }

    let fromValue: string | null = null;
    if (dto.kind === 'name') {
      const p = await this.supabase.client
        .from('participants')
        .select('full_name')
        .eq('id', ticket.participant_id)
        .maybeSingle<{ full_name: string }>();
      if (p.error) this.fail('participant', p.error);
      fromValue = p.data?.full_name ?? null;
    }

    const { data, error } = await this.supabase.client
      .from('registration_change_requests')
      .insert({
        event_id: ticket.event_id,
        ticket_id: ticket.id,
        participant_id: ticket.participant_id,
        kind: dto.kind,
        from_value: fromValue,
        to_value: dto.toValue,
        to_category_id: dto.kind === 'ticket_type' ? dto.toCategoryId : null,
        to_division_id: dto.kind === 'division' ? dto.toDivisionId : null,
        note: dto.note ?? null,
        status: 'pending',
        requested_by_user: userId,
      })
      .select('id')
      .single<{ id: string }>();
    if (error?.code === '23505')
      throw new ConflictException(
        'A name correction for this entry is already waiting for the organiser',
      );
    if (error) this.fail('change request', error);
    return { id: data?.id };
  }

  /**
   * Owner or admin moves an entry to another ticket type of the same event. No money moves: the entry keeps the price it was
   * bought at, and the price difference (positive: the person owes the organiser, negative: the organiser owes the person) is
   * recorded in the audit row to be settled outside the site. The database capacity trigger has the last word on a full type.
   */
  async moveTicketType(
    organizerId: string,
    eventId: string,
    ticketId: string,
    actorId: string,
    dto: MoveTicketTypeDto,
  ) {
    const ticket = await this.ownedTicket(organizerId, ticketId);
    if (ticket.event_id !== eventId)
      throw new NotFoundException('Entry not found');
    if (!OPEN_TICKET.includes(ticket.status)) {
      throw new ConflictException(
        'Only an active entry can be moved to another ticket type',
      );
    }
    if (dto.toCategoryId === ticket.category_id) {
      throw new BadRequestException('The entry is already on that ticket type');
    }
    const found = await this.supabase.client
      .from('event_categories')
      .select('id, label, price_inr, capacity, slots_taken, is_sold_out')
      .eq('event_id', eventId)
      .in('id', [dto.toCategoryId, ticket.category_id ?? dto.toCategoryId]);
    if (found.error) this.fail('ticket types', found.error);
    const types = (found.data ?? []) as unknown as {
      id: string;
      label: string;
      price_inr: number | null;
      capacity: number | null;
      slots_taken: number | null;
      is_sold_out: boolean | null;
    }[];
    const target = types.find((c) => c.id === dto.toCategoryId);
    if (!target) throw new BadRequestException('Ticket type not available');
    if (categoryFull(target)) {
      throw new ConflictException('That ticket type is full');
    }
    const from = types.find((c) => c.id === ticket.category_id);

    const update = await this.supabase.client
      .from('tickets')
      .update({ category_id: target.id, wave_id: null })
      .eq('id', ticket.id)
      .eq('event_id', eventId);
    if (update.error) {
      if (/sold out|check_violation/i.test(update.error.message)) {
        throw new ConflictException('That ticket type is full');
      }
      this.fail('move ticket type', update.error);
    }

    const priceDifferenceInr = (target.price_inr ?? 0) - ticket.price_inr;
    const owes =
      priceDifferenceInr === 0
        ? 'no price difference'
        : priceDifferenceInr > 0
          ? `participant owes the organiser Rs ${priceDifferenceInr}`
          : `organiser owes the participant Rs ${-priceDifferenceInr}`;
    await writeAudit(this.supabase, {
      organizerId,
      eventId,
      actorUserId: actorId,
      action: 'registration.move_ticket_type',
      entityType: 'ticket',
      entityId: ticket.id,
      summary: `Moved from ${from?.label ?? 'a ticket type'} to ${target.label}: ${owes}, settled outside the site`,
      changes: {
        fromCategoryId: ticket.category_id ?? null,
        toCategoryId: target.id,
        priceDifferenceInr,
        note: dto.note ?? null,
      },
    });
    return {
      ticketId: ticket.id,
      fromCategoryId: ticket.category_id ?? null,
      toCategoryId: target.id,
      toLabel: target.label,
      priceDifferenceInr,
    };
  }

  /** Cancellation requests participants sent for an event. */
  async listCancellationRequests(
    organizerId: string,
    eventId: string,
    query: CancellationsQueryDto,
  ) {
    await this.ownedEvent(organizerId, eventId);
    const page = query.page ?? 1;
    const limit = query.limit ?? 25;
    let request = this.supabase.client
      .from('registration_cancellations')
      .select(
        'id, event_id, ticket_id, order_id, requested_by, status, reason, refund_amount_inr, refund_status, refund_note, decided_at, created_at',
        { count: 'exact' },
      )
      .eq('event_id', eventId);
    if (query.status) request = request.eq('status', query.status);
    const { data, error, count } = await request
      .order('created_at', { ascending: false })
      .range((page - 1) * limit, page * limit - 1);
    if (error) this.fail('cancellation list', error);
    const total = count ?? 0;
    return {
      data: data ?? [],
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  /**
   * Approve or reject a participant cancellation request. On approve: calls cancel_registration
   * (ticket -> cancelled, cancellation row -> completed) and writes a 'registration.cancel_via_request'
   * audit row. On reject: sets the row to 'rejected' and keeps the ticket open.
   */
  async decideCancellation(
    organizerId: string,
    eventId: string,
    requestId: string,
    actorId: string,
    dto: DecideCancellationDto,
  ) {
    await this.ownedEvent(organizerId, eventId);
    const found = await this.supabase.client
      .from('registration_cancellations')
      .select('id, event_id, ticket_id, status')
      .eq('id', requestId)
      .eq('event_id', eventId)
      .maybeSingle<{
        id: string;
        event_id: string;
        ticket_id: string;
        status: string;
      }>();
    if (found.error) this.fail('cancellation find', found.error);
    if (!found.data) throw new NotFoundException('Request not found');
    if (found.data.status !== 'requested' && found.data.status !== 'approved') {
      throw new ConflictException('This request has already been decided');
    }

    if (!dto.approve) {
      const upd = await this.supabase.client
        .from('registration_cancellations')
        .update({
          status: 'rejected',
          refund_note: dto.note ?? null,
          decided_by: actorId,
          decided_at: new Date().toISOString(),
        })
        .eq('id', found.data.id)
        .eq('event_id', eventId);
      if (upd.error) this.fail('cancellation reject', upd.error);
      await writeAudit(this.supabase, {
        organizerId,
        eventId,
        actorUserId: actorId,
        action: 'registration.change_decision',
        entityType: 'registration_cancellation',
        entityId: found.data.id,
        summary: 'Cancellation request rejected',
        changes: { approve: false },
      });
      return { id: found.data.id, status: 'rejected' };
    }

    const refundInr = dto.refundInr ?? 0;
    if (refundInr > 0)
      await this.assertRefundWithinPaid(
        await this.ownedTicket(organizerId, found.data.ticket_id),
        refundInr,
      );
    const rpc = await this.supabase.client.rpc('cancel_registration', {
      p_ticket: found.data.ticket_id,
      p_by: 'organizer',
      p_user: actorId,
      p_reason: null,
      p_refund_inr: refundInr,
      p_refund_note: dto.note ?? null,
      p_mark_refunded: dto.markRefunded ?? false,
    });
    if (rpc.error) this.rpcFail('cancel via request', rpc.error);
    await writeAudit(this.supabase, {
      organizerId,
      eventId,
      actorUserId: actorId,
      action: 'registration.cancel_via_request',
      entityType: 'ticket',
      entityId: found.data.ticket_id,
      summary: 'Participant cancellation approved: entry cancelled',
      changes: {
        requestId: found.data.id,
        refundInr,
        markRefunded: dto.markRefunded ?? false,
      },
    });
    const typeLookup = await this.supabase.client
      .from('tickets')
      .select('category_id')
      .eq('id', found.data.ticket_id)
      .maybeSingle<{ category_id: string | null }>();
    if (typeLookup.data?.category_id) {
      await this.waitlist.autoPromoteAfterCancel(
        organizerId,
        eventId,
        typeLookup.data.category_id,
      );
    }
    return {
      id: found.data.id,
      status: 'completed',
      cancellationId: rpc.data as string,
    };
  }

  /**
   * Organiser-initiated transfer to another attendee. No money moves. Ticket id and QR payload are
   * kept; attendee name, email and phone are overwritten and the stored participant row is updated
   * in step. Refused when transfer is switched off, the event is cancelled/postponed/paused, or the
   * ticket is not open.
   */
  async transferTicket(
    organizerId: string,
    eventId: string,
    ticketId: string,
    actorId: string,
    dto: TransferTicketDto,
  ) {
    const ticket = await this.transferableTicket(organizerId, ticketId);
    if (ticket.event_id !== eventId)
      throw new NotFoundException('Entry not found');
    if (!OPEN_TICKET.includes(ticket.status)) {
      throw new ConflictException(
        'Only an active entry can be transferred to another person',
      );
    }

    const evt = await this.supabase.client
      .from('events')
      .select('status')
      .eq('id', eventId)
      .maybeSingle<{ status: string }>();
    if (evt.error) this.fail('event status', evt.error);
    const evStatus = evt.data?.status ?? '';
    if (
      evStatus === 'cancelled' ||
      evStatus === 'postponed' ||
      evStatus === 'paused'
    ) {
      throw new ConflictException(
        'This event is not active; transfers are not allowed',
      );
    }

    const settings = await this.supabase.client
      .from('event_settings')
      .select('allow_transfer')
      .eq('event_id', eventId)
      .maybeSingle<{ allow_transfer: boolean | null }>();
    if (settings.error) this.fail('settings', settings.error);
    if (settings.data?.allow_transfer !== true) {
      throw new ForbiddenException('Transfers are switched off for this event');
    }

    const fromName = ticket.attendee_name ?? null;
    const now = new Date().toISOString();
    // A new code: the link and QR the previous holder (or buyer) was sent stop working.
    const token = newQrToken();
    const pass = {
      qr_token: token,
      qr_payload: qrPayload(token),
      qr_svg: qrSvg(qrPayload(token)),
    };
    const update = await this.supabase.client
      .from('tickets')
      .update({
        ...pass,
        attendee_name: dto.newHolderName,
        attendee_email: dto.newHolderEmail,
        attendee_phone: dto.newHolderPhone ?? null,
        attendee_user_id: null,
        transferred_at: now,
      })
      .eq('id', ticket.id)
      .eq('event_id', eventId);
    if (update.error) {
      // transferred_at may not exist; retry without it so the transfer still goes through.
      if (isMissingColumn(update.error)) {
        const retry = await this.supabase.client
          .from('tickets')
          .update({
            qr_token: token,
            attendee_name: dto.newHolderName,
            attendee_email: dto.newHolderEmail,
            attendee_phone: dto.newHolderPhone ?? null,
            attendee_user_id: null,
          })
          .eq('id', ticket.id)
          .eq('event_id', eventId);
        if (retry.error) this.fail('transfer ticket', retry.error);
      } else {
        this.fail('transfer ticket', update.error);
      }
    }
    let emailed = 'skipped';
    if (ticket.participant_id) {
      const partUpd = await this.supabase.client
        .from('participants')
        .update({
          full_name: dto.newHolderName,
          email: dto.newHolderEmail,
          phone: dto.newHolderPhone ?? null,
        })
        .eq('id', ticket.participant_id);
      if (partUpd.error)
        this.logger.warn(`transfer participant -> ${partUpd.error.message}`);
      // Only once the record holds the new address, or the new pass would go to the old one.
      else if (this.notify)
        emailed = await this.notify.resendTicket(organizerId, ticket.id);
    }

    await writeAudit(this.supabase, {
      organizerId,
      eventId,
      actorUserId: actorId,
      action: 'registration.transfer',
      entityType: 'ticket',
      entityId: ticket.id,
      summary: `Transferred to ${dto.newHolderName}`,
      changes: {
        fromName,
        toName: dto.newHolderName,
        toEmail: dto.newHolderEmail,
        note: dto.note ?? null,
      },
    });
    return {
      ticketId: ticket.id,
      newHolderName: dto.newHolderName,
      newHolderEmail: dto.newHolderEmail,
      emailed,
    };
  }

  /** The owned ticket plus the fields the transfer uses. */
  private async transferableTicket(organizerId: string, ticketId: string) {
    const { data, error } = await this.supabase.client
      .from('tickets')
      .select(
        'id, event_id, status, attendee_name, participant_id, events!inner(organizer_id)',
      )
      .eq('id', ticketId)
      .eq('events.organizer_id', organizerId)
      .maybeSingle<{
        id: string;
        event_id: string;
        status: string;
        attendee_name: string | null;
        participant_id: string | null;
      }>();
    if (error) this.fail('ticket', error);
    if (!data) throw new NotFoundException('Entry not found');
    return data;
  }

  /** Adds the target ticket type name and price to change requests, so the organiser sees names, not ids. */
  private async withTicketTypeNames<
    T extends { to_category_id?: string | null },
  >(rows: T[]) {
    const ids = [
      ...new Set(rows.map((r) => r.to_category_id).filter(Boolean)),
    ] as string[];
    const names = new Map<string, { label: string; price_inr: number }>();
    if (ids.length > 0) {
      const cats = await this.supabase.client
        .from('event_categories')
        .select('id, label, price_inr')
        .in('id', ids);
      if (cats.error) {
        this.logger.warn(`change target names -> ${cats.error.message}`);
      }
      for (const c of (cats.data ?? []) as unknown as {
        id: string;
        label: string;
        price_inr: number | null;
      }[]) {
        names.set(c.id, { label: c.label, price_inr: c.price_inr ?? 0 });
      }
    }
    return rows.map((r) => ({
      ...r,
      to_ticket_type: r.to_category_id
        ? (names.get(r.to_category_id) ?? null)
        : null,
    }));
  }

  /** The organiser can switch participant edits off, or lock them from a date (event_settings). Missing row: allowed. */
  private async assertChangesAllowed(eventId: string) {
    if (await changesClosed(this.supabase.client, eventId))
      throw new ConflictException(
        'The last day for changes to entries has passed',
      );
    const { data, error } = await this.supabase.client
      .from('event_settings')
      .select('participants_can_edit, edit_locked_at')
      .eq('event_id', eventId)
      .maybeSingle<{
        participants_can_edit: boolean;
        edit_locked_at: string | null;
      }>();
    if (error) {
      this.logger.warn(`change policy -> ${error.code ?? 'error'}`);
      return;
    }
    if (!data) return;
    const locked =
      data.edit_locked_at != null &&
      new Date(data.edit_locked_at).getTime() <= Date.now();
    if (data.participants_can_edit === false || locked) {
      throw new ForbiddenException(
        'The organiser has closed changes to entries for this event',
      );
    }
  }

  private async assertNotFull(categoryId: string) {
    const { data, error } = await this.supabase.client
      .from('event_categories')
      .select('capacity, slots_taken, is_sold_out')
      .eq('id', categoryId)
      .maybeSingle<{
        capacity: number | null;
        slots_taken: number | null;
        is_sold_out: boolean | null;
      }>();
    if (error) this.fail('ticket type', error);
    if (data && categoryFull(data)) {
      throw new ConflictException('That ticket type is full');
    }
  }

  private async ownedEvent(organizerId: string, eventId: string) {
    const { data, error } = await this.supabase.client
      .from('events')
      .select('id')
      .eq('id', eventId)
      .eq('organizer_id', organizerId)
      .maybeSingle();
    if (error) this.fail('event', error);
    if (!data) throw new NotFoundException('Event not found');
  }

  private async ownedTicket(
    organizerId: string,
    ticketId: string,
  ): Promise<OwnedTicket> {
    const { data, error } = await this.supabase.client
      .from('tickets')
      .select(
        'id, event_id, category_id, status, price_inr, discount_inr, events!inner(organizer_id)',
      )
      .eq('id', ticketId)
      .eq('events.organizer_id', organizerId)
      .maybeSingle<OwnedTicket>();
    if (error) this.fail('ticket', error);
    if (!data) throw new NotFoundException('Entry not found');
    return data;
  }

  private async holderTicket(userId: string, ticketId: string) {
    const { data, error } = await this.supabase.client
      .from('tickets')
      .select('id, event_id, order_id, participant_id, status')
      .eq('id', ticketId)
      .or(`buyer_id.eq.${userId},attendee_user_id.eq.${userId}`)
      .maybeSingle<{
        id: string;
        event_id: string;
        order_id: string;
        participant_id: string;
        status: string;
      }>();
    if (error) this.fail('holder ticket', error);
    if (!data) throw new NotFoundException('Entry not found');
    return data;
  }

  private async sameEvent(
    table: 'event_categories' | 'event_divisions',
    id: string,
    ticket: { event_id: string },
  ) {
    const { data, error } = await this.supabase.client
      .from(table)
      .select('id')
      .eq('id', id)
      .eq('event_id', ticket.event_id)
      .maybeSingle();
    if (error) this.fail(table, error);
    if (!data) throw new BadRequestException('Option not available');
  }

  private rpcFail(action: string, error: DbError): never {
    const conflict = conflictFor(error.message);
    if (conflict) throw new ConflictException(conflict);
    this.fail(action, error);
  }

  private fail(action: string, error: DbError): never {
    this.logger.error(`${action} -> ${error.message}`);
    throw new InternalServerErrorException('Could not complete that request');
  }
}
