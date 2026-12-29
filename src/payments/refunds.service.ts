import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { NotifyService } from '../common/mail/notify.service';
import { failWith, isMissing } from '../organiser/growth/growth.shared';
import { writeAudit } from '../organiser/waivers/audit-log';
import { istToday } from '../registrations/registrations.logic';
import { SupabaseService } from '../supabase.service';
import { PAYMENTS_OFF, PaymentsService } from './payments.service';
import { RazorpayClient, RazorpayError, razorpayKeys } from './razorpay.client';
import { paidForTicket } from './refund-math';
import { cleanRules, daysBefore, suggestedRefund } from './refund-rules';

/** Refunds sent per "refund everyone" request, so one request cannot run past the proxy time limit. */
const REFUND_BATCH = 20;
const MAX_EVENT_ENTRIES = 2000;

interface TicketRow {
  id: string;
  order_id: string;
  events: { organizer_id: string; start_date: string | null } | null;
}

export interface Cancellation {
  id: string;
  ticket_id: string;
  order_id: string;
  status: string;
  refund_amount_inr: number;
  refund_status: string;
}

/** Refunds an organiser sends: what the saved rules suggest, and the money back through the payment provider. */
@Injectable()
export class RefundsService {
  private readonly logger = new Logger(RefundsService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly razorpay: RazorpayClient,
    private readonly payments: PaymentsService,
    private readonly notify: NotifyService,
  ) {}

  async quote(organizerId: string, eventId: string, ticketId: string) {
    const ticket = await this.ownedTicket(organizerId, eventId, ticketId);
    const [settings, paid, payment] = await Promise.all([
      this.supabase.client
        .from('event_settings')
        .select('cancellation_rules')
        .eq('event_id', eventId)
        .maybeSingle(),
      paidForTicket(this.supabase, ticket.order_id, ticket.id),
      this.capturedPayment(ticket.order_id),
    ]);
    if (settings.error && !isMissing(settings.error))
      failWith(this.logger, 'load the refund rules', settings.error);
    const rules = cleanRules(
      (settings.data as { cancellation_rules?: unknown } | null)
        ?.cancellation_rules,
    );
    const start = ticket.events?.start_date;
    const days = start ? daysBefore(istToday(), start) : 0;
    const suggestion = suggestedRefund(rules, days, paid);
    const cancelled = await this.supabase.client
      .from('registration_cancellations')
      .select('id, refund_amount_inr, refund_status')
      .eq('ticket_id', ticket.id)
      .eq('status', 'completed')
      .limit(1);
    if (cancelled.error && !isMissing(cancelled.error))
      failWith(this.logger, 'load the cancellation', cancelled.error);
    const rows = (cancelled.data ?? []) as Pick<
      Cancellation,
      'id' | 'refund_amount_inr' | 'refund_status'
    >[];
    return {
      cancellation: rows[0] ?? null,
      paid_inr: paid,
      days_before: days,
      rules,
      suggested_inr: suggestion?.amountInr ?? null,
      suggested_pct: suggestion?.pct ?? null,
      paid_online: payment !== null,
      can_refund_online: payment !== null && razorpayKeys() !== null,
    };
  }

  /**
   * Sends the refund recorded on a cancellation. The refunds row (unique provider_refund_id) is claimed before the
   * provider is called, so two clicks or two organisers cannot send the money twice.
   */
  async send(
    organizerId: string,
    eventId: string,
    cancellationId: string,
    actorId: string,
    amountInr?: number,
  ) {
    if (!razorpayKeys()) throw new ServiceUnavailableException(PAYMENTS_OFF);
    const client = this.supabase.client;
    const found = await client
      .from('registration_cancellations')
      .select(
        'id, ticket_id, order_id, status, refund_amount_inr, refund_status',
      )
      .eq('id', cancellationId)
      .eq('event_id', eventId)
      .maybeSingle<Cancellation>();
    if (found.error)
      failWith(this.logger, 'load the cancellation', found.error);
    if (!found.data) throw new NotFoundException('Cancellation not found');
    const c = found.data;
    const ticket = await this.ownedTicket(organizerId, eventId, c.ticket_id);
    if (c.status !== 'completed')
      throw new ConflictException('Cancel the entry before refunding it');
    if (c.refund_status === 'processed' || c.refund_status === 'manual')
      throw new ConflictException('This refund has already been settled');

    const amount = amountInr ?? c.refund_amount_inr;
    if (!Number.isInteger(amount) || amount < 1)
      throw new BadRequestException('Enter the amount to refund');
    const paid = await paidForTicket(this.supabase, ticket.order_id, ticket.id);
    if (amount > paid)
      throw new BadRequestException(
        'Refund cannot be more than the amount paid',
      );
    const payment = await this.capturedPayment(ticket.order_id);
    if (!payment)
      throw new ConflictException(
        'This entry was not paid online. Return the money yourself and record it',
      );
    const sent = await client
      .from('refunds')
      .select('amount_inr')
      .eq('payment_id', payment.id)
      .neq('status', 'failed');
    if (sent.error) failWith(this.logger, 'load refunds', sent.error);
    const already = ((sent.data ?? []) as { amount_inr: number }[]).reduce(
      (n, r) => n + r.amount_inr,
      0,
    );
    if (already + amount > payment.amount_inr)
      throw new BadRequestException(
        'Refunds would be more than the payment for this booking',
      );

    const claim = `pending:cancel:${c.id}`;
    const claimed = await client.from('refunds').insert({
      payment_id: payment.id,
      amount_inr: amount,
      provider_refund_id: claim,
      status: 'pending',
      reason: 'Entry cancelled',
    });
    if (claimed.error) {
      if (claimed.error.code === '23505')
        throw new ConflictException('This refund is already being sent');
      failWith(this.logger, 'save the refund', claimed.error);
    }
    let refund: Awaited<ReturnType<RazorpayClient['refund']>>;
    try {
      refund = await this.razorpay.refund(
        payment.provider_payment_id,
        amount * 100,
        { claim },
        `${claim}:${amount}`,
      );
    } catch (err) {
      this.logger.error(`refund ${c.id}: ${String(err)}`);
      if (err instanceof RazorpayError && err.definite) {
        await client.from('refunds').delete().eq('provider_refund_id', claim);
        throw new ConflictException(
          `The payment service refused the refund: ${err.message}`,
        );
      }
      // Unknown outcome: the claim stays so it is not sent twice; the webhook settles it.
      throw new InternalServerErrorException(
        'We could not confirm the refund. Check the payment dashboard before trying again',
      );
    }
    const state = refund.status === 'processed' ? 'processed' : 'pending';
    const saved = await client
      .from('refunds')
      .update({ provider_refund_id: refund.id, status: state })
      .eq('provider_refund_id', claim);
    if (saved.error) this.logger.error(`refund id: ${saved.error.message}`);
    const marked = await client
      .from('registration_cancellations')
      .update({
        refund_amount_inr: amount,
        // Sent: it leaves the "refunds due" list. refund.failed brings it back.
        refund_status: 'processed',
      })
      .eq('id', c.id);
    if (marked.error)
      this.logger.error(`refund status: ${marked.error.message}`);
    await this.payments.markRefunded(payment.id, ticket.order_id);
    await writeAudit(this.supabase, this.logger, {
      organizerId,
      eventId,
      actorUserId: actorId,
      action: 'registration.refund',
      entityType: 'ticket',
      entityId: ticket.id,
      summary: 'Refund sent to the buyer',
      changes: { amountInr: amount },
    });
    await this.notify.refund(ticket.order_id, amount);
    return { id: c.id, amount_inr: amount, status: state };
  }

  /** What "refund everyone" would do for a cancelled event. Nothing is changed. */
  async eventRefundPreview(organizerId: string, eventId: string) {
    const due = await this.dueForEvent(organizerId, eventId);
    return {
      entries: due.online.length,
      amount_inr: due.online.reduce((n, e) => n + e.amount_inr, 0),
      by_hand: due.byHand,
      can_refund_online: razorpayKeys() !== null,
    };
  }

  /**
   * A cancelled event: cancels each entry paid online and sends its money back, a batch at a time (call again while
   * `remaining` is above zero). Every send goes through `send`, so its claim stops money going out twice. An entry the
   * organiser already cancelled with no refund decided stays as they left it.
   */
  async refundCancelledEvent(
    organizerId: string,
    eventId: string,
    actorId: string,
  ) {
    if (!razorpayKeys()) throw new ServiceUnavailableException(PAYMENTS_OFF);
    const due = await this.dueForEvent(organizerId, eventId);
    let sent = 0;
    let amount = 0;
    const failed: { ticket_id: string; message: string }[] = [];
    for (const entry of due.online.slice(0, REFUND_BATCH)) {
      try {
        let cancellationId = entry.cancellation_id;
        if (!cancellationId) {
          const rpc = await this.supabase.client.rpc('cancel_registration', {
            p_ticket: entry.ticket_id,
            p_by: 'organizer',
            p_user: actorId,
            p_reason: 'Event cancelled',
            p_refund_inr: entry.amount_inr,
            p_refund_note: null,
            p_mark_refunded: false,
          });
          if (rpc.error) failWith(this.logger, 'cancel the entry', rpc.error);
          cancellationId = rpc.data as string;
        }
        await this.send(
          organizerId,
          eventId,
          cancellationId,
          actorId,
          entry.amount_inr,
        );
        sent += 1;
        amount += entry.amount_inr;
      } catch (err) {
        failed.push({
          ticket_id: entry.ticket_id,
          message: err instanceof Error ? err.message : 'Could not refund',
        });
      }
    }
    return {
      sent,
      amount_inr: amount,
      failed,
      remaining: Math.max(due.online.length - REFUND_BATCH, 0) + failed.length,
      by_hand: due.byHand,
    };
  }

  /** Entries of a cancelled event still owed money: those paid online, and a count of those paid to the organiser. */
  private async dueForEvent(organizerId: string, eventId: string) {
    const client = this.supabase.client;
    const event = await client
      .from('events')
      .select('id, status, organizer_id')
      .eq('id', eventId)
      .eq('organizer_id', organizerId)
      .maybeSingle<{ status: string; organizer_id: string }>();
    if (event.error) failWith(this.logger, 'load the event', event.error);
    if (!event.data || event.data.organizer_id !== organizerId)
      throw new NotFoundException('Event not found');
    if (event.data.status !== 'cancelled')
      throw new ConflictException('Cancel the event before refunding everyone');
    const tickets = await client
      .from('tickets')
      .select('id, order_id, status, price_inr')
      .eq('event_id', eventId)
      .in('status', ['confirmed', 'checked_in', 'no_show', 'cancelled'])
      .order('id', { ascending: true })
      .limit(MAX_EVENT_ENTRIES);
    if (tickets.error) failWith(this.logger, 'load the entries', tickets.error);
    const cancellations = await client
      .from('registration_cancellations')
      .select('id, ticket_id, refund_amount_inr, refund_status')
      .eq('event_id', eventId)
      .eq('status', 'completed')
      .limit(MAX_EVENT_ENTRIES);
    if (cancellations.error && !isMissing(cancellations.error))
      failWith(this.logger, 'load the cancellations', cancellations.error);
    const cancelled = new Map(
      ((cancellations.data ?? []) as Cancellation[]).map((c) => [
        c.ticket_id,
        c,
      ]),
    );
    const paidOrders = new Map<string, boolean>();
    const online: {
      ticket_id: string;
      cancellation_id: string | null;
      amount_inr: number;
    }[] = [];
    let byHand = 0;
    for (const t of (tickets.data ?? []) as {
      id: string;
      order_id: string;
      status: string;
      price_inr: number;
    }[]) {
      const prior = cancelled.get(t.id);
      if (
        t.status === 'cancelled' &&
        !(
          prior &&
          prior.refund_amount_inr > 0 &&
          ['pending', 'failed'].includes(prior.refund_status)
        )
      )
        continue;
      // A send whose outcome the provider never confirmed: leave it, so it is not tried again and cannot fill the batch.
      if (prior) {
        const held = await client
          .from('refunds')
          .select('id')
          .eq('provider_refund_id', `pending:cancel:${prior.id}`)
          .limit(1);
        if ((held.data ?? []).length > 0) continue;
      }
      if (!paidOrders.has(t.order_id))
        paidOrders.set(
          t.order_id,
          (await this.capturedPayment(t.order_id)) !== null,
        );
      if (!paidOrders.get(t.order_id)) {
        if (t.price_inr > 0) byHand += 1;
        continue;
      }
      const amount =
        t.status === 'cancelled'
          ? prior!.refund_amount_inr
          : await paidForTicket(this.supabase, t.order_id, t.id);
      if (amount > 0)
        online.push({
          ticket_id: t.id,
          cancellation_id: t.status === 'cancelled' ? prior!.id : null,
          amount_inr: amount,
        });
    }
    return { online, byHand };
  }

  private async capturedPayment(orderId: string) {
    const { data, error } = await this.supabase.client
      .from('payments')
      .select('id, provider_payment_id, amount_inr')
      .eq('order_id', orderId)
      .eq('provider', 'razorpay')
      .in('status', ['captured', 'partially_refunded'])
      .limit(1);
    if (error) {
      if (isMissing(error)) return null;
      failWith(this.logger, 'load the payment', error);
    }
    return (
      (
        (data ?? []) as {
          id: string;
          provider_payment_id: string;
          amount_inr: number;
        }[]
      )[0] ?? null
    );
  }

  private async ownedTicket(
    organizerId: string,
    eventId: string,
    ticketId: string,
  ): Promise<TicketRow> {
    const { data, error } = await this.supabase.client
      .from('tickets')
      .select('id, order_id, events!inner(organizer_id, start_date)')
      .eq('id', ticketId)
      .eq('event_id', eventId)
      .eq('events.organizer_id', organizerId)
      .maybeSingle();
    if (error) failWith(this.logger, 'load the entry', error);
    const row = data as unknown as TicketRow | null;
    if (!row || row.events?.organizer_id !== organizerId)
      throw new NotFoundException('Entry not found');
    return row;
  }
}
