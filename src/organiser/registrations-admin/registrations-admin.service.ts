import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { writeAudit } from '../verification/audit-log';
import { confirmOrder } from '../../registrations/registration-lifecycle';
import type {
  CancelTicketDto,
  ChangeRequestsQueryDto,
  DecideChangeDto,
  RequestCancellationDto,
  RequestChangeDto,
} from './dto/registrations-admin.dto';

const CHANGE_COLUMNS =
  'id, event_id, ticket_id, kind, from_value, to_value, note, status, requested_by_email, decided_at, decision_note, applied_at, created_at';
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

  constructor(private readonly supabase: SupabaseService) {}

  async cancel(
    organizerId: string,
    ticketId: string,
    actorId: string,
    dto: CancelTicketDto,
  ) {
    const ticket = await this.ownedTicket(organizerId, ticketId);
    const refundInr = dto.refundInr ?? 0;
    if (refundInr > Math.max(ticket.price_inr - ticket.discount_inr, 0)) {
      throw new BadRequestException(
        'Refund cannot be more than the amount paid',
      );
    }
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
    return { ticketId: ticket.id, status: 'confirmed' };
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
      data: data ?? [],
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
    if (dto.kind === 'ticket_type' && !dto.toCategoryId) {
      throw new BadRequestException('toCategoryId is required');
    }
    if (dto.kind === 'division' && !dto.toDivisionId) {
      throw new BadRequestException('toDivisionId is required');
    }
    if (dto.toCategoryId) {
      await this.sameEvent('event_categories', dto.toCategoryId, ticket);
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
    if (error) this.fail('change request', error);
    return { id: data?.id };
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
        'id, event_id, status, price_inr, discount_inr, events!inner(organizer_id)',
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
