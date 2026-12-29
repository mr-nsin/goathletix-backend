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
import { fail, isMissing, soft } from './seller.shared';

type Row = Record<string, unknown>;

/** Forward only, one step at a time. Cancelling and refunding need the payment provider. */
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

/** Fulfilment and returns. Money is never touched here. */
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
    return { ...order, shipment: shipments.rows[0] ?? null };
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
