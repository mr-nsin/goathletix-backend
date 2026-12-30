import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase.service';
import type { OrderStatusDto, ReturnDecisionDto } from './dto/seller-ops.dto';
import { writeSellerAudit } from './seller.audit';
import { stockStatusFrom } from './seller.logic';
import { fail, isMissing, soft } from './seller.shared';

type Row = Record<string, unknown>;

/** Forward only, one step at a time. Cancelling is its own call; refunding needs the payment provider. */
export const NEXT_STATUS: Record<string, string> = {
  pending: 'accepted',
  accepted: 'packed',
  packed: 'shipped',
  shipped: 'delivered',
};
export const NEXT_RETURN: Record<string, readonly string[]> = {
  requested: ['approved', 'rejected'],
  approved: ['received'],
};
const STAMP: Record<string, string> = {
  accepted: 'accepted_at',
  shipped: 'shipped_at',
  delivered: 'delivered_at',
};

/** Only an order that has not left the seller can be cancelled. */
export const CANCELLABLE: readonly string[] = ['pending', 'accepted', 'packed'];

/** PostgREST and Postgres codes for a function the database does not have yet. */
const NO_FUNCTION = new Set(['PGRST202', '42883']);

/** Fulfilment, cancellation and returns. Money is never touched here. */
@Injectable()
export class SellerOrdersService {
  private readonly logger = new Logger(SellerOrdersService.name);

  constructor(private readonly supabase: SupabaseService) {}

  private async own(sellerId: string, orderId: string) {
    const { data, error } = await this.supabase.client
      .from('seller_orders')
      .select(
        'id, status, subtotal_inr, shipping_inr, tax_inr, total_inr, commission_inr, shipping_address, created_at, accepted_at, shipped_at, delivered_at, order_items(id, title_snapshot, sku_snapshot, quantity, unit_price_inr, line_total_inr)',
      )
      .eq('id', orderId)
      .eq('seller_id', sellerId)
      .maybeSingle<Row>();
    if (error) {
      if (isMissing(error)) throw new NotFoundException('Not found');
      return fail(this.logger, 'order lookup', error);
    }
    if (!data) throw new NotFoundException('Not found');
    return data;
  }

  async get(sellerId: string, orderId: string) {
    const order = await this.own(sellerId, orderId);
    const shipments = await soft<Row>(
      this.logger,
      'order shipments',
      this.supabase.client
        .from('shipments')
        .select('id, carrier, tracking_number, tracking_url, status')
        .eq('seller_order_id', orderId),
    );
    // These columns arrive with pending SQL 20270109000001; without them nothing can be cancelled.
    const cancel = await soft<Row>(
      this.logger,
      'order cancellation',
      this.supabase.client
        .from('seller_orders')
        .select('cancelled_at, cancel_reason, refund_due_inr')
        .eq('id', orderId)
        .eq('seller_id', sellerId),
    );
    return {
      ...order,
      ...(cancel.rows[0] ?? {}),
      cancel_supported: cancel.available,
      shipment: shipments.rows[0] ?? null,
    };
  }

  /**
   * Cancels an unshipped order: the database releases the held stock and records the refund as due, in one
   * transaction. No money moves: there is no payment provider.
   */
  async cancel(
    sellerId: string,
    userId: string,
    orderId: string,
    reason: string,
  ) {
    const order = await this.own(sellerId, orderId);
    const notNow = () =>
      new ConflictException(
        'Only an order that has not shipped can be cancelled.',
      );
    if (!CANCELLABLE.includes(String(order.status))) throw notNow();
    const { data, error } = (await this.supabase.client.rpc(
      'cancel_seller_order',
      {
        p_seller: sellerId,
        p_order: orderId,
        p_actor: userId,
        p_reason: reason,
      },
    )) as { data: unknown; error: { code?: string } | null };
    if (error) {
      if (isMissing(error) || NO_FUNCTION.has(error.code ?? ''))
        throw new ServiceUnavailableException(
          'Cancelling orders is not switched on yet.',
        );
      return fail(this.logger, 'order cancel', error);
    }
    if (data === 'not_found') throw new NotFoundException('Not found');
    if (data !== 'cancelled') throw notNow();
    await this.refreshStockStatus(orderId);
    await writeSellerAudit(this.supabase, {
      sellerId,
      actorUserId: userId,
      action: 'order.cancelled',
      entityType: 'seller_order',
      entityId: orderId,
      summary: `Order cancelled: ${reason.slice(0, 80)}`,
    });
    return this.get(sellerId, orderId);
  }

  /** The in stock / low label on each product of the order, after its stock was released. Never fails the cancel. */
  private async refreshStockStatus(orderId: string) {
    const items = await this.supabase.client
      .from('order_items')
      .select('product_id')
      .eq('seller_order_id', orderId);
    const ids = new Set(
      ((items.data ?? []) as Row[])
        .map((i) => i.product_id)
        .filter((id): id is string => typeof id === 'string'),
    );
    for (const id of ids) {
      const { data } = await this.supabase.client
        .from('product_variants')
        .select('stock_qty, reserved_qty, low_stock_threshold, is_active')
        .eq('product_id', id);
      const status = stockStatusFrom(data ?? []);
      if (status)
        await this.supabase.client
          .from('products')
          .update({ stock_status: status })
          .eq('id', id);
    }
  }

  async advance(
    sellerId: string,
    userId: string,
    orderId: string,
    dto: OrderStatusDto,
  ) {
    const order = await this.own(sellerId, orderId);
    const from = String(order.status);
    if (NEXT_STATUS[from] !== dto.status)
      throw new ConflictException(
        `This order is ${from}. It cannot be marked ${dto.status}.`,
      );
    if (dto.status === 'shipped' && (!dto.carrier || !dto.tracking_number))
      throw new BadRequestException(
        'Add the courier name and tracking number.',
      );

    const patch: Row = { status: dto.status };
    if (STAMP[dto.status]) patch[STAMP[dto.status]] = new Date().toISOString();
    const { data, error } = await this.supabase.client
      .from('seller_orders')
      .update(patch)
      .eq('id', orderId)
      .eq('seller_id', sellerId)
      .eq('status', from)
      .select('id')
      .maybeSingle();
    // Raised by the stock trigger (SQL 20270110000001).
    if (error?.code === 'GA001')
      throw new ConflictException('This order is not paid yet.');
    if (error?.code === 'GA002')
      throw new ConflictException('This order was cancelled.');
    if (error) return fail(this.logger, 'order update', error);
    if (!data)
      throw new ConflictException('This order changed. Reload and try again.');

    if (dto.status === 'shipped') {
      const ship = await this.supabase.client.from('shipments').insert({
        seller_order_id: orderId,
        carrier: dto.carrier,
        tracking_number: dto.tracking_number,
        tracking_url: dto.tracking_url ?? null,
        status: 'in_transit',
        shipped_at: patch.shipped_at,
      });
      if (ship.error) {
        // Put the order back so the tracking details can be entered again.
        await this.supabase.client
          .from('seller_orders')
          .update({ status: from, shipped_at: null })
          .eq('id', orderId)
          .eq('seller_id', sellerId);
        if (isMissing(ship.error))
          throw new ServiceUnavailableException('Shipping is not switched on.');
        return fail(this.logger, 'shipment insert', ship.error);
      }
    }
    if (dto.status === 'delivered')
      await this.supabase.client
        .from('shipments')
        .update({ status: 'delivered', delivered_at: patch.delivered_at })
        .eq('seller_order_id', orderId);
    await writeSellerAudit(this.supabase, {
      sellerId,
      actorUserId: userId,
      action: `order.${dto.status}`,
      entityType: 'seller_order',
      entityId: orderId,
      summary: `Order marked ${dto.status}`,
    });
    return this.get(sellerId, orderId);
  }

  async decideReturn(
    sellerId: string,
    userId: string,
    returnId: string,
    dto: ReturnDecisionDto,
  ) {
    const found = await this.supabase.client
      .from('return_requests')
      .select(
        'id, status, order_item:order_items!inner(seller_order:seller_orders!inner(seller_id))',
      )
      .eq('id', returnId)
      .eq('order_item.seller_order.seller_id', sellerId)
      .maybeSingle<{ id: string; status: string }>();
    if (found.error) {
      if (isMissing(found.error)) throw new NotFoundException('Not found');
      return fail(this.logger, 'return lookup', found.error);
    }
    if (!found.data) throw new NotFoundException('Not found');
    const from = found.data.status;
    if (!NEXT_RETURN[from]?.includes(dto.status))
      throw new ConflictException(
        `This return is ${from}. It cannot be marked ${dto.status}.`,
      );
    if (dto.status === 'rejected' && !dto.seller_note)
      throw new BadRequestException('Tell the shopper why.');
    const patch: Row = { status: dto.status };
    if (dto.seller_note) patch.seller_note = dto.seller_note;
    const { data, error } = await this.supabase.client
      .from('return_requests')
      .update(patch)
      .eq('id', returnId)
      .eq('status', from)
      .select('id, status, seller_note')
      .maybeSingle();
    if (error) return fail(this.logger, 'return update', error);
    if (!data)
      throw new ConflictException('This return changed. Reload and try again.');
    await writeSellerAudit(this.supabase, {
      sellerId,
      actorUserId: userId,
      action: `return.${dto.status}`,
      entityType: 'return_request',
      entityId: returnId,
      summary: `Return ${dto.status}`,
    });
    return data;
  }
}
