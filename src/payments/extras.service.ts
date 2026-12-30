import {
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { isMissing } from '../organiser/growth/growth.shared';
import { parseGuestToken } from '../organiser/registrations-admin/guest-tickets.service';
import {
  unitPrice,
  istToday,
  type CategoryRow,
} from '../registrations/registrations.logic';
import {
  ageOnDay,
  buyerFeePct,
  categoryRefusal,
  eventRefusal,
  orderMoney,
  type SaleCategory,
} from '../registrations/sale-rules';
import { salesEndAt } from '../registrations/sales-extras';
import { SupabaseService } from '../supabase.service';
import { PAYMENTS_OFF, type CheckoutStart } from './payments.service';
import { RazorpayClient, razorpayKeys } from './razorpay.client';

type Cat = CategoryRow &
  SaleCategory & {
    team_size_min?: number | null;
    team_size_max?: number | null;
  };

interface TicketRow {
  id: string;
  event_id: string;
  order_id: string;
  category_id: string;
  participant_id: string | null;
  status: string;
  price_inr: number | null;
}

interface EventRow {
  id: string;
  start_date: string | null;
  end_date: string | null;
  status: string;
  publication_status: string;
  ticketing_mode: string;
  registration_closes_at: string | null;
  tax_mode: string | null;
  gst_rate: number | null;
  fee_paid_by: string | null;
  platform_fee_pct: number | null;
}

export interface BuyExtra {
  kind: 'addon' | 'upgrade';
  addon_ids?: string[];
  category_id?: string;
  expected_total_inr: number;
}

/**
 * Add-ons and ticket type upgrades bought after registration, from the ticket link. Each purchase is its own order and
 * payment, so the original booking's money, refunds and reports are not changed. The price is worked out here; the order
 * stays unpaid ('cancelled') until a verified payment delivers it (extras.apply.ts).
 */
@Injectable()
export class ExtrasService {
  private readonly logger = new Logger(ExtrasService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly razorpay: RazorpayClient,
  ) {}

  async offer(rawToken: string) {
    const ticket = await this.ticket(rawToken);
    const bought = await this.supabase.client
      .from('order_extras')
      .select('label, status')
      .eq('ticket_id', ticket.id)
      .in('status', ['applied', 'refunded']);
    const none = {
      available: false,
      payments_on: razorpayKeys() !== null,
      message: null as string | null,
      addons: [] as {
        id: string;
        name: string;
        amount_inr: number;
        total_inr: number;
      }[],
      upgrades: [] as {
        category_id: string;
        label: string;
        difference_inr: number;
        total_inr: number;
      }[],
      bought: (bought.data ?? []) as { label: string; status: string }[],
    };
    if (bought.error) {
      if (isMissing(bought.error)) return none;
      this.fail('extras', bought.error);
    }
    const ev = await this.openEvent(ticket);
    if (!ev) return none;
    const options = await this.options(ticket, ev);
    const available = options.addons.length + options.upgrades.length > 0;
    return {
      ...none,
      available,
      message:
        available && !none.payments_on
          ? 'Online payments are not switched on yet. Ask the organiser.'
          : null,
      addons: options.addons.map((a) => ({
        ...a,
        total_inr: this.money(ev, a.amount_inr, 'addon').total_inr,
      })),
      upgrades: options.upgrades.map((u) => ({
        ...u,
        total_inr: this.money(ev, u.difference_inr, 'upgrade').total_inr,
      })),
    };
  }

  async start(rawToken: string, dto: BuyExtra): Promise<CheckoutStart> {
    const keys = razorpayKeys();
    if (!keys) throw new ServiceUnavailableException(PAYMENTS_OFF);
    const client = this.supabase.client;
    const ticket = await this.ticket(rawToken);
    const ev = await this.openEvent(ticket);
    if (!ev)
      throw new UnprocessableEntityException(
        'Changes to this booking are closed',
      );
    const options = await this.options(ticket, ev);

    let addons: { fee_item_id: string; name: string; amount_inr: number }[] =
      [];
    let to: (typeof options.upgrades)[number] | undefined;
    let base: number;
    let label: string;
    if (dto.kind === 'addon') {
      const ids = [...new Set(dto.addon_ids ?? [])];
      addons = ids.flatMap((id) => {
        const a = options.addons.find((x) => x.id === id);
        return a
          ? [{ fee_item_id: a.id, name: a.name, amount_inr: a.amount_inr }]
          : [];
      });
      if (!ids.length || addons.length !== ids.length)
        throw new ConflictException('That add-on is no longer offered');
      base = addons.reduce((n, a) => n + a.amount_inr, 0);
      label = addons.map((a) => a.name).join(', ');
    } else {
      to = options.upgrades.find((u) => u.category_id === dto.category_id);
      if (!to)
        throw new ConflictException('That ticket type is no longer offered');
      base = to.difference_inr;
      label = `Upgrade to ${to.label}`;
    }
    label = label.slice(0, 400);
    const money = this.money(ev, base, dto.kind);
    if (money.total_inr !== dto.expected_total_inr)
      throw new ConflictException({
        code: 'PRICE_CHANGED',
        message: 'The price changed. Check it and try again',
        total_inr: money.total_inr,
      });

    // One purchase can wait for payment per entry: the same one is paid again, an older different one is dropped.
    const waiting = await client
      .from('order_extras')
      .select('order_id, label')
      .eq('ticket_id', ticket.id)
      .eq('status', 'awaiting')
      .maybeSingle<{ order_id: string; label: string }>();
    if (waiting.error) this.fail('waiting purchase', waiting.error);
    if (waiting.data) {
      const earlier = await client
        .from('payments')
        .select('provider_order_id, amount_inr, orders(order_number)')
        .eq('order_id', waiting.data.order_id)
        .in('status', ['created', 'failed'])
        .limit(1);
      if (earlier.error) this.fail('earlier payment', earlier.error);
      const row = (earlier.data ?? [])[0] as unknown as
        | {
            provider_order_id: string;
            amount_inr: number;
            orders: { order_number: string } | null;
          }
        | undefined;
      if (
        row &&
        waiting.data.label === label &&
        row.amount_inr === money.total_inr
      )
        return this.checkout(
          waiting.data.order_id,
          row.orders?.order_number ?? '',
          keys.keyId,
          row.provider_order_id,
          money.total_inr,
        );
      const dropped = await client
        .from('order_extras')
        .update({ status: 'expired' })
        .eq('order_id', waiting.data.order_id)
        .eq('status', 'awaiting');
      if (dropped.error) this.fail('drop purchase', dropped.error);
    }

    const order = await client
      .from('orders')
      .insert({
        ...(await this.buyer(ticket)),
        order_kind: 'tickets',
        status: 'cancelled',
        cancelled_at: new Date().toISOString(),
        event_context_id: ticket.event_id,
        shipping_inr: 0,
        ...money,
      })
      .select('id, order_number')
      .single<{ id: string; order_number: string }>();
    if (order.error || !order.data)
      this.fail('create order', order.error ?? { message: 'no row' });
    const saved = await client.from('order_extras').insert({
      order_id: order.data.id,
      event_id: ticket.event_id,
      ticket_id: ticket.id,
      kind: dto.kind,
      addons,
      from_category_id: to ? ticket.category_id : null,
      to_category_id: to?.category_id ?? null,
      label,
      status: 'awaiting',
    });
    if (saved.error?.code === '23505')
      throw new ConflictException('A purchase is already open. Try again');
    if (saved.error) this.fail('save purchase', saved.error);

    let providerOrderId: string;
    try {
      providerOrderId = (
        await this.razorpay.createOrder(
          money.total_inr * 100,
          order.data.order_number,
          { order_id: order.data.id },
        )
      ).id;
    } catch (err) {
      this.logger.error(`provider order: ${String(err)}`);
      await client
        .from('order_extras')
        .update({ status: 'expired' })
        .eq('order_id', order.data.id);
      throw new ServiceUnavailableException(
        'The payment service did not answer. Nothing was charged. Try again',
      );
    }
    const payment = await client.from('payments').insert({
      order_id: order.data.id,
      provider: 'razorpay',
      provider_order_id: providerOrderId,
      amount_inr: money.total_inr,
      status: 'created',
    });
    if (payment.error) this.fail('save payment', payment.error);
    return this.checkout(
      order.data.id,
      order.data.order_number,
      keys.keyId,
      providerOrderId,
      money.total_inr,
    );
  }

  private checkout(
    orderId: string,
    orderNumber: string,
    keyId: string,
    providerOrderId: string,
    total: number,
  ): CheckoutStart {
    return {
      status: 'created',
      order_id: orderId,
      order_number: orderNumber,
      key_id: keyId,
      razorpay_order_id: providerOrderId,
      amount_paise: total * 100,
      currency: 'INR',
      timeout_seconds: 900,
    };
  }

  private money(ev: EventRow, base: number, kind: BuyExtra['kind']) {
    return orderMoney(
      kind === 'upgrade' ? [base] : [],
      ev.tax_mode,
      ev.gst_rate,
      0,
      [],
      buyerFeePct(ev),
      kind === 'addon' ? base : 0,
    );
  }

  private async ticket(rawToken: string): Promise<TicketRow> {
    const token = parseGuestToken(rawToken);
    if (!token) throw new NotFoundException('Ticket not found');
    const { data, error } = await this.supabase.client
      .from('tickets')
      .select(
        'id, event_id, order_id, category_id, participant_id, status, price_inr',
      )
      .eq('qr_token', token)
      .maybeSingle<TicketRow>();
    if (error) this.fail('ticket', error);
    if (!data) throw new NotFoundException('Ticket not found');
    return data;
  }

  /** The event when the entry can still be changed: confirmed, on sale here, not over, registration not closed. */
  private async openEvent(ticket: TicketRow): Promise<EventRow | null> {
    if (ticket.status !== 'confirmed') return null;
    const client = this.supabase.client;
    const { data: ev, error } = await client
      .from('events')
      .select(
        'id, start_date, end_date, status, publication_status, ticketing_mode, registration_closes_at, tax_mode, gst_rate, fee_paid_by, platform_fee_pct',
      )
      .eq('id', ticket.event_id)
      .maybeSingle<EventRow>();
    if (error) this.fail('event', error);
    const now = new Date();
    if (
      !ev ||
      ev.ticketing_mode !== 'platform' ||
      ev.publication_status !== 'published' ||
      ev.status === 'postponed' ||
      eventRefusal(ev, istToday(now))
    )
      return null;
    const closes =
      (await salesEndAt(client, ev.id)) ?? ev.registration_closes_at;
    if (closes && new Date(closes) < now) return null;
    const settings = await client
      .from('event_settings')
      .select('registration_open')
      .eq('event_id', ev.id)
      .maybeSingle<{ registration_open: boolean | null }>();
    if (settings.error && !isMissing(settings.error))
      this.fail('settings', settings.error);
    return settings.data?.registration_open === false ? null : ev;
  }

  private async options(ticket: TicketRow, ev: EventRow) {
    const client = this.supabase.client;
    const now = new Date();
    const today = istToday(now);
    const [fees, have, cats, person, fields] = await Promise.all([
      client
        .from('event_fee_items')
        .select('id, kind, name, amount_inr, is_active')
        .eq('event_id', ev.id)
        .eq('is_active', true),
      client
        .from('ticket_addons')
        .select('fee_item_id')
        .eq('ticket_id', ticket.id),
      client.from('event_categories').select('*').eq('event_id', ev.id),
      client
        .from('participants')
        .select('gender, birth_date')
        .eq('id', ticket.participant_id ?? ticket.id)
        .maybeSingle<{ gender: string | null; birth_date: string | null }>(),
      client
        .from('event_form_fields')
        .select('category_id, is_required')
        .eq('event_id', ev.id),
    ]);
    if (cats.error) this.fail('ticket types', cats.error);
    if (person.error) this.fail('participant', person.error);
    if (fields.error && !isMissing(fields.error))
      this.fail('questions', fields.error);

    // Without the add-on tables nothing can be recorded, so no add-on is offered.
    const owned = new Set(
      ((have.data ?? []) as { fee_item_id: string }[]).map(
        (a) => a.fee_item_id,
      ),
    );
    const addons =
      fees.error || have.error
        ? []
        : (
            (fees.data ?? []) as {
              id: string;
              kind: string;
              name: string;
              amount_inr: number;
            }[]
          )
            .filter(
              (f) => f.kind === 'addon' && f.amount_inr > 0 && !owned.has(f.id),
            )
            .map((f) => ({
              id: f.id,
              name: f.name,
              amount_inr: f.amount_inr,
            }));

    const all = (cats.data ?? []) as Cat[];
    const current = all.find((c) => c.id === ticket.category_id);
    const team = (c: Cat) =>
      (c.team_size_min ?? 1) > 1 || (c.team_size_max ?? 1) > 1;
    // A ticket type with its own required question would be left unanswered by a move.
    const asks = new Set(
      (
        (fields.data ?? []) as {
          category_id: string | null;
          is_required: boolean;
        }[]
      )
        .filter((f) => f.is_required && f.category_id)
        .map((f) => f.category_id),
    );
    const who = person.data;
    const paid = ticket.price_inr ?? 0;
    const upgrades =
      !current || team(current)
        ? []
        : all.flatMap((c) => {
            if (c.id === current.id || team(c) || asks.has(c.id)) return [];
            if (categoryRefusal(c, 1, now, false)) return [];
            const price = unitPrice(c, today);
            if (!price || price.price <= paid) return [];
            if (
              (c.gender === 'female' || c.gender === 'male') &&
              who?.gender !== c.gender
            )
              return [];
            if (c.min_age !== null || c.max_age !== null) {
              if (!who?.birth_date) return [];
              const age = ageOnDay(who.birth_date, c, ev.start_date ?? today);
              if (
                (c.min_age !== null && age < c.min_age) ||
                (c.max_age !== null && age > c.max_age)
              )
                return [];
            }
            return [
              {
                category_id: c.id,
                label: c.label,
                difference_inr: price.price - paid,
              },
            ];
          });
    return { addons, upgrades };
  }

  /** The receipt goes to the person on the entry, else to whoever booked it. */
  private async buyer(ticket: TicketRow) {
    const { data, error } = await this.supabase.client
      .from('orders')
      .select('user_id, buyer_name, buyer_email, buyer_phone')
      .eq('id', ticket.order_id)
      .maybeSingle<{
        user_id: string | null;
        buyer_name: string | null;
        buyer_email: string | null;
        buyer_phone: string | null;
      }>();
    if (error) this.fail('booking', error);
    if (!data) throw new NotFoundException('Booking not found');
    return data;
  }

  private fail(what: string, error: { message?: string }): never {
    this.logger.error(`${what}: ${error.message}`);
    throw new InternalServerErrorException('Something went wrong. Try again');
  }
}
