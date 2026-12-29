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
