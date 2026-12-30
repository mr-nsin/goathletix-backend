import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { NotifyService } from '../common/mail/notify.service';
import { isMissing } from '../organiser/growth/growth.shared';
import {
  confirmOrder,
  releaseExpired,
} from '../registrations/registration-lifecycle';
import { SupabaseService } from '../supabase.service';
import { deliverExtra, findExtra, type ExtraRow } from './extras.apply';
import {
  RazorpayClient,
  RazorpayError,
  razorpayKeys,
  validSignature,
  type RazorpayKeys,
  type RazorpayPayment,
  type RazorpayRefund,
} from './razorpay.client';

export const PAYMENTS_OFF = {
  code: 'PAYMENTS_OFF',
  message: 'Online payments are not switched on yet',
};

interface PaymentRow {
  id: string;
  order_id: string;
  provider_order_id: string;
  provider_payment_id: string | null;
  amount_inr: number;
  status: string;
}

interface OrderState {
  id: string;
  order_number: string;
  status: string;
  total_inr: number;
  paid_at: string | null;
  event_context_id: string | null;
  tickets:
    { id: string; status: string; reserved_until: string | null }[] | null;
}

export type CheckoutStart =
  | { status: 'paid'; order_id: string }
  | {
      status: 'created';
      order_id: string;
      order_number: string;
      key_id: string;
      razorpay_order_id: string;
      amount_paise: number;
      currency: string;
      timeout_seconds: number;
    };

export interface SettleResult {
  /** paid: the entry is confirmed. refunded: no place could be given, money goes back. processing: not final yet. */
  status: 'paid' | 'refunded' | 'processing' | 'failed';
  order_id: string;
  /** Not finished here: a webhook must be delivered again. */
  retry?: boolean;
}

const PAYMENT_COLUMNS =
  'id, order_id, provider_order_id, provider_payment_id, amount_inr, status';
const ORDER_COLUMNS =
  'id, order_number, status, total_inr, paid_at, event_context_id, tickets(id, status, reserved_until)';
const PAID_TICKET = ['confirmed', 'checked_in', 'no_show'];

/**
 * Online payments. The amount always comes from the order row (computed by the server at registration), never from
 * the browser. A booking is confirmed only after a signature made with our secret, or a signed webhook, and every
 * step is safe to repeat: the browser callback and the webhook both arrive, in either order, sometimes twice.
 */
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly razorpay: RazorpayClient,
    private readonly notify: NotifyService,
  ) {}

  /** The key id is public: the browser needs it to open the checkout. */
  config() {
    const keys = razorpayKeys();
    return { enabled: keys !== null, key_id: keys?.keyId ?? null };
  }

  async createCheckout(orderId: string): Promise<CheckoutStart> {
    const keys = this.keys();
    let order = await this.order(orderId);
    if (order.event_context_id) {
      await releaseExpired(
        this.supabase.client,
        this.logger,
        order.event_context_id,
      );
      order = await this.order(orderId);
    }
    if (order.status === 'paid')
      return { status: 'paid' as const, order_id: order.id };
    const tickets = order.tickets ?? [];
    const held = tickets.filter((t) => t.status === 'reserved');
    const now = Date.now();
    const until = held
      .map((t) => (t.reserved_until ? Date.parse(t.reserved_until) : NaN))
      .filter((n) => !Number.isNaN(n));
    const holdEnds = until.length ? Math.min(...until) : null;
    if (
      order.status !== 'pending_payment' ||
      held.length === 0 ||
      (holdEnds !== null && holdEnds <= now)
    )
      throw new ConflictException({
        code: 'HOLD_ENDED',
        message: 'The hold on your place has ended. Start the booking again',
      });
    if (held.length !== tickets.length)
      throw new ConflictException(
        'This booking has changed. Start the booking again',
      );
    if (order.total_inr <= 0)
      throw new BadRequestException('There is nothing to pay');

    const existing = await this.supabase.client
      .from('payments')
      .select(PAYMENT_COLUMNS)
      .eq('order_id', order.id)
      .eq('provider', 'razorpay')
      .in('status', ['created', 'failed']);
    if (existing.error) this.dbFail('load payment', existing.error);
    let providerOrderId = ((existing.data ?? []) as PaymentRow[]).find(
      (p) => p.amount_inr === order.total_inr,
    )?.provider_order_id;

    if (!providerOrderId) {
      const made = await this.provider(() =>
        this.razorpay.createOrder(order.total_inr * 100, order.order_number, {
          order_id: order.id,
        }),
      );
      const saved = await this.supabase.client.from('payments').insert({
        order_id: order.id,
        provider: 'razorpay',
        provider_order_id: made.id,
        amount_inr: order.total_inr,
        status: 'created',
      });
      // Another tab saved its provider order first: use that one.
      if (saved.error?.code === '23505') return this.createCheckout(orderId);
      if (saved.error) this.dbFail('save payment', saved.error);
      providerOrderId = made.id;
    }
    return {
      status: 'created' as const,
      order_id: order.id,
      order_number: order.order_number,
      key_id: keys.keyId,
      razorpay_order_id: providerOrderId,
      amount_paise: order.total_inr * 100,
      currency: 'INR',
      /** The checkout window closes when the hold does. */
      timeout_seconds:
        holdEnds === null
          ? 900
          : Math.max(60, Math.floor((holdEnds - now) / 1000)),
    };
  }

  /** The browser's callback after payment. */
  async verify(dto: {
    razorpay_order_id: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
  }): Promise<SettleResult> {
    const keys = this.keys();
    if (
      !validSignature(
        keys.keySecret,
        `${dto.razorpay_order_id}|${dto.razorpay_payment_id}`,
        dto.razorpay_signature,
      )
    )
      throw new UnauthorizedException('Payment signature does not match');
    const row = await this.paymentByOrder(dto.razorpay_order_id);
    if (!row) throw new NotFoundException('Payment not found');
    let payment: RazorpayPayment;
    try {
      payment = await this.razorpay.fetchPayment(dto.razorpay_payment_id);
      if (payment.status === 'authorized')
        payment = await this.razorpay.capture(payment.id, row.amount_inr * 100);
    } catch (err) {
      // The webhook settles it; the buyer is told it is being checked.
      this.logger.warn(`verify: ${String(err)}`);
      return { status: 'processing', order_id: row.order_id };
    }
    if (payment.order_id !== row.provider_order_id)
      throw new UnauthorizedException('Payment does not belong to this order');
    if (payment.status !== 'captured')
      return {
        status: payment.status === 'failed' ? 'failed' : 'processing',
        order_id: row.order_id,
      };
    return this.settle(row, payment);
  }

  /** `raw` must be the request body exactly as received: the signature is over those bytes. */
  async webhook(raw: Buffer | undefined, signature: unknown) {
    const secret = razorpayKeys()?.webhookSecret;
    if (!secret) throw new ServiceUnavailableException(PAYMENTS_OFF);
    if (!raw || !validSignature(secret, raw, signature))
      throw new UnauthorizedException('Signature does not match');
    let event: {
      event?: string;
      payload?: {
        payment?: { entity?: RazorpayPayment };
        refund?: { entity?: RazorpayRefund };
      };
    };
    try {
      event = JSON.parse(raw.toString('utf8')) as typeof event;
    } catch {
      throw new BadRequestException('Body is not JSON');
    }
    const payment = event.payload?.payment?.entity;
    const refund = event.payload?.refund?.entity;
    if (event.event?.startsWith('refund.') && refund) {
      if (event.event === 'refund.processed')
        await this.refundSettled(refund, 'processed');
      else if (event.event === 'refund.failed')
        await this.refundSettled(refund, 'failed');
      return { ok: true };
    }
    if (!payment?.order_id) return { ok: true, ignored: true };
    const row = await this.paymentByOrder(payment.order_id);
    if (!row) return { ok: true, ignored: true };
    if (event.event === 'payment.captured' || event.event === 'order.paid') {
      const settled = await this.settle(row, payment);
      if (settled.retry)
        throw new ServiceUnavailableException('Still being recorded');
    } else if (event.event === 'payment.failed') {
      const res = await this.supabase.client
        .from('payments')
        .update({ status: 'failed' })
        .eq('id', row.id)
        .eq('status', 'created');
      if (res.error) this.dbFail('mark failed', res.error);
    }
    return { ok: true };
  }

  /** Records a captured payment and confirms the booking, or sends the money back when no place can be given. */
  async settle(
    row: PaymentRow,
    payment: RazorpayPayment,
  ): Promise<SettleResult> {
    const done = (status: SettleResult['status']): SettleResult => ({
      status,
      order_id: row.order_id,
    });
    if (payment.amount !== row.amount_inr * 100 || payment.currency !== 'INR') {
      this.logger.error(
        `payment ${payment.id}: amount does not match order ${row.order_id}`,
      );
      return done('processing');
    }
    const recorded = await this.supabase.client
      .from('payments')
      .update({
        status: 'captured',
        provider_payment_id: payment.id,
        method: payment.method ?? null,
      })
      .eq('id', row.id)
      .in('status', ['created', 'authorized', 'failed']);
    if (recorded.error) this.dbFail('record payment', recorded.error);

    // An add-on or upgrade bought after registration has its own order with no tickets.
    const extra = await findExtra(this.supabase.client, row.order_id);
    if (extra) return this.settleExtra(extra, row, payment);

    let order = await this.order(row.order_id);
    const open = () =>
      (order.tickets ?? []).filter((t) => t.status === 'reserved');
    let confirmed = 0;
    if (open().length > 0) {
      confirmed = await confirmOrder(
        this.supabase.client,
        this.logger,
        order.id,
      );
      order = await this.order(row.order_id);
    }
    if ((order.tickets ?? []).some((t) => PAID_TICKET.includes(t.status))) {
      if (confirmed > 0) await this.notify.bookingConfirmed(order.id);
      return done('paid');
    }
    // Entries cancelled after they were paid for are the organiser's refund to make, never an automatic one.
    if (order.paid_at) return done('paid');
    await this.returnUnplaced(row, payment);
    return done('refunded');
  }

  private async settleExtra(
    extra: ExtraRow,
    row: PaymentRow,
    payment: RazorpayPayment,
  ): Promise<SettleResult> {
    const client = this.supabase.client;
    // Money already on its way back is never also delivered.
    const sent = await client
      .from('refunds')
      .select('id')
      .eq('payment_id', row.id)
      .neq('status', 'failed');
    if (sent.error) this.dbFail('load refunds', sent.error);
    if (extra.status !== 'applied' && (sent.data ?? []).length > 0)
      return { status: 'refunded', order_id: row.order_id };

    const result = await deliverExtra(client, extra);
    if (result === 'busy')
      return { status: 'processing', order_id: row.order_id, retry: true };
    if (result !== 'refund') return { status: result, order_id: row.order_id };
    await this.returnUnplaced(
      row,
      payment,
      'The add-on or upgrade could not be given',
      false,
    );
    const marked = await client
      .from('order_extras')
      .update({ status: 'refunded' })
      .eq('order_id', row.order_id);
    if (marked.error) this.dbFail('mark refunded', marked.error);
    return { status: 'refunded', order_id: row.order_id };
  }

  /**
   * The hold ran out before the money arrived and the seats went back on sale: the whole payment is returned.
   * The refunds row, unique on provider_refund_id, is the claim that makes this happen once.
   */
  private async returnUnplaced(
    row: PaymentRow,
    payment: RazorpayPayment,
    reason = 'The seat hold ended before the payment arrived',
    late = true,
  ) {
    const claim = `pending:auto:${payment.id}`;
    const prior = await this.supabase.client
      .from('refunds')
      .select('id')
      .eq('payment_id', row.id)
      .neq('status', 'failed');
    if (prior.error) this.dbFail('load refunds', prior.error);
    if ((prior.data ?? []).length > 0) return;
    const claimed = await this.supabase.client.from('refunds').insert({
      payment_id: row.id,
      amount_inr: row.amount_inr,
      provider_refund_id: claim,
      status: 'pending',
      reason,
    });
    if (claimed.error) {
      if (claimed.error.code === '23505') return;
      this.dbFail('claim refund', claimed.error);
    }
    try {
      const refund = await this.razorpay.refund(
        payment.id,
        row.amount_inr * 100,
        { claim },
        claim,
      );
      const saved = await this.supabase.client
        .from('refunds')
        .update({ provider_refund_id: refund.id })
        .eq('provider_refund_id', claim);
      if (saved.error) this.logger.error(`refund id: ${saved.error.message}`);
      await this.markRefunded(row.id, row.order_id);
      await this.notify.refund(row.order_id, row.amount_inr, late);
    } catch (err) {
      this.logger.error(
        `automatic refund of ${payment.id} failed: ${String(err)}`,
      );
      if (err instanceof RazorpayError && err.definite) {
        await this.supabase.client
          .from('refunds')
          .update({ status: 'failed', provider_refund_id: null })
          .eq('provider_refund_id', claim);
      }
      // Throwing makes Razorpay deliver the webhook again.
      throw new InternalServerErrorException('Could not return the payment');
    }
  }

  /** Keeps the payment and order states in step with the money actually sent back. */
  async markRefunded(paymentId: string, orderId: string) {
    const client = this.supabase.client;
    const [payment, refunds] = await Promise.all([
      client
        .from('payments')
        .select('amount_inr')
        .eq('id', paymentId)
        .maybeSingle(),
      client
        .from('refunds')
        .select('amount_inr')
        .eq('payment_id', paymentId)
        .neq('status', 'failed'),
    ]);
    if (payment.error || refunds.error) return;
    const total =
      (payment.data as { amount_inr?: number } | null)?.amount_inr ?? 0;
    const back = ((refunds.data ?? []) as { amount_inr: number }[]).reduce(
      (n, r) => n + r.amount_inr,
      0,
    );
    const status = back >= total ? 'refunded' : 'partially_refunded';
    await client.from('payments').update({ status }).eq('id', paymentId);
    await client
      .from('orders')
      .update({ status })
      .eq('id', orderId)
      .in('status', ['paid', 'partially_refunded']);
  }

  /** A refund.processed or refund.failed webhook. Found by the refund id, or by the claim sent in its notes. */
  private async refundSettled(
    refund: RazorpayRefund,
    status: 'processed' | 'failed',
  ) {
    const client = this.supabase.client;
    const claim = refund.notes?.claim;
    const find = (key: string) =>
      client
        .from('refunds')
        .select('id, status, payment_id')
        .eq('provider_refund_id', key)
        .maybeSingle<{ id: string; status: string; payment_id: string }>();
    let found = await find(refund.id);
    if (!found.data && claim) found = await find(claim);
    if (found.error) this.dbFail('load refund', found.error);
    if (!found.data || found.data.status === status) return;
    const saved = await client
      .from('refunds')
      .update({ status, provider_refund_id: refund.id })
      .eq('id', found.data.id);
    if (saved.error) this.dbFail('save refund', saved.error);
    const cancellation = claim?.startsWith('pending:cancel:')
      ? claim.slice('pending:cancel:'.length)
      : null;
    if (cancellation) {
      await client
        .from('registration_cancellations')
        .update({ refund_status: status })
        .eq('id', cancellation);
    }
  }

  private keys(): RazorpayKeys {
    const keys = razorpayKeys();
    if (!keys) throw new ServiceUnavailableException(PAYMENTS_OFF);
    return keys;
  }

  private async provider<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (err) {
      this.logger.error(`razorpay: ${String(err)}`);
      throw new ServiceUnavailableException(
        'The payment service did not answer. Try again in a minute',
      );
    }
  }

  private async order(id: string): Promise<OrderState> {
    const { data, error } = await this.supabase.client
      .from('orders')
      .select(ORDER_COLUMNS)
      .eq('id', id)
      .maybeSingle();
    if (error) this.dbFail('load order', error);
    if (!data) throw new NotFoundException('Booking not found');
    return data;
  }

  private async paymentByOrder(providerOrderId: string) {
    const { data, error } = await this.supabase.client
      .from('payments')
      .select(PAYMENT_COLUMNS)
      .eq('provider', 'razorpay')
      .eq('provider_order_id', providerOrderId)
      .limit(1);
    if (error) this.dbFail('load payment', error);
    return ((data ?? []) as PaymentRow[])[0] ?? null;
  }

  private dbFail(
    what: string,
    error: { code?: string; message: string },
  ): never {
    if (isMissing(error)) throw new ServiceUnavailableException(PAYMENTS_OFF);
    this.logger.error(`${what}: ${error.code ?? ''} ${error.message}`);
    throw new InternalServerErrorException(
      'Could not complete the payment step',
    );
  }
}
