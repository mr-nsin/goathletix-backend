import { Injectable, Logger } from '@nestjs/common';
import { SupabaseService } from '../supabase.service';
import type { PageQueryDto } from './dto/seller.dto';
import {
  average,
  dailySeries,
  isLowStock,
  REVENUE_STATUSES,
  shipTo,
  type VariantStock,
} from './seller.logic';
import { fail, isMissingColumn, meta, pageArgs, soft } from './seller.shared';

type Row = Record<string, unknown>;
const ORDER_STATUSES = [
  'pending',
  'accepted',
  'packed',
  'shipped',
  'delivered',
  'cancelled',
  'returned',
];

/** Read-only views of a seller's money and customers. Nothing here writes, and nothing is invented: an empty store answers zeros. */
@Injectable()
export class SellerCommerceService {
  private readonly logger = new Logger(SellerCommerceService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async overview(sellerId: string, days = 30, now = new Date()) {
    const since = new Date(now.getTime() - days * 86_400_000).toISOString();
    const products = await soft<Row>(
      this.logger,
      'overview products',
      this.supabase.client
        .from('products')
        .select(
          'id, review_status, is_active, product_variants(stock_qty, reserved_qty, low_stock_threshold, is_active)',
        )
        .eq('seller_id', sellerId)
        .limit(5000),
    );
    const byStatus: Record<string, number> = {
      draft: 0,
      pending_review: 0,
      approved: 0,
      rejected: 0,
      changes_requested: 0,
      archived: 0,
    };
    let lowStock = 0;
    const productIds: string[] = [];
    for (const p of products.rows) {
      productIds.push(String(p.id));
      if (p.is_active === false) byStatus.archived += 1;
      else {
        const s = String(p.review_status);
        byStatus[s] = (byStatus[s] ?? 0) + 1;
        const variants = (p.product_variants as VariantStock[] | null) ?? [];
        if (variants.some(isLowStock)) lowStock += 1;
      }
    }

    const orders = await soft<{
      status: string;
      total_inr: number;
      created_at: string;
    }>(
      this.logger,
      'overview orders',
      this.supabase.client
        .from('seller_orders')
        .select('status, total_inr, created_at')
        .eq('seller_id', sellerId)
        .gte('created_at', since)
        .limit(5000),
    );
    const ordersByStatus: Record<string, number> = {};
    let revenue = 0;
    const counted: { created_at: string; total_inr: number }[] = [];
    for (const o of orders.rows) {
      ordersByStatus[o.status] = (ordersByStatus[o.status] ?? 0) + 1;
      if ((REVENUE_STATUSES as readonly string[]).includes(o.status)) {
        revenue += o.total_inr;
        counted.push(o);
      }
    }

    const returnsPending = await this.pendingReturns(sellerId);
    let reviews = { count: 0, average: null as number | null };
    if (productIds.length) {
      const r = await soft<{ rating: number }>(
        this.logger,
        'overview reviews',
        this.supabase.client
          .from('product_reviews')
          .select('rating')
          .in('product_id', productIds)
          .eq('status', 'published')
          .limit(5000),
      );
      reviews = {
        count: r.rows.length,
        average: average(r.rows.map((x) => x.rating)),
      };
    }
    const kyc = await soft<{ kyc_status: string }>(
      this.logger,
      'overview kyc',
      this.supabase.client
        .from('seller_private')
        .select('kyc_status')
        .eq('seller_id', sellerId)
        .limit(1),
    );
    const store = await this.supabase.client
      .from('sellers')
      .select('status')
      .eq('id', sellerId)
      .maybeSingle<{ status: string }>();
    if (store.error) fail(this.logger, 'overview store', store.error);

    return {
      store_status: store.data?.status ?? 'pending',
      kyc_status: kyc.rows[0]?.kyc_status ?? 'not_started',
      products: {
        total: products.rows.length - byStatus.archived,
        by_status: byStatus,
      },
      low_stock_count: lowStock,
      returns_pending: returnsPending,
      orders: {
        window_days: days,
        available: orders.available,
        total: orders.rows.length,
        by_status: ordersByStatus,
        revenue_inr: revenue,
        series: dailySeries(counted, days, now),
      },
      reviews,
    };
  }

  private async pendingReturns(sellerId: string) {
    const r = await soft<Row>(
      this.logger,
      'returns pending',
      this.supabase.client
        .from('return_requests')
        .select(
          'id, order_item:order_items!inner(seller_order:seller_orders!inner(seller_id))',
        )
        .eq('status', 'requested')
        .eq('order_item.seller_order.seller_id', sellerId)
        .limit(1000),
    );
    return r.rows.length;
  }

  async orders(sellerId: string, query: PageQueryDto) {
    const { page, limit, from, to } = pageArgs(query.page, query.limit);
    let q = this.supabase.client
      .from('seller_orders')
      .select(
        'id, status, subtotal_inr, shipping_inr, tax_inr, total_inr, commission_inr, shipping_address, created_at, shipped_at, delivered_at, order_items(title_snapshot, quantity, line_total_inr)',
        { count: 'exact' },
      )
      .eq('seller_id', sellerId);
    if (query.status && ORDER_STATUSES.includes(query.status))
      q = q.eq('status', query.status);
    const res = await soft<Row>(
      this.logger,
      'orders list',
      q.order('created_at', { ascending: false }).range(from, to),
    );
    return {
      available: res.available,
      data: res.rows.map((o) => {
        const { shipping_address, ...rest } = o;
        return { ...rest, ship_to: shipTo(shipping_address) };
      }),
      meta: meta(res.count, page, limit),
    };
  }

  async returns(sellerId: string, query: PageQueryDto) {
    const { page, limit, from, to } = pageArgs(query.page, query.limit);
    const res = await soft<Row>(
      this.logger,
      'returns list',
      this.supabase.client
        .from('return_requests')
        .select(
          'id, quantity, reason, status, seller_note, created_at, order_item:order_items!inner(title_snapshot, seller_order:seller_orders!inner(seller_id))',
          { count: 'exact' },
        )
        .eq('order_item.seller_order.seller_id', sellerId)
        .order('created_at', { ascending: false })
        .range(from, to),
    );
    return {
      available: res.available,
      data: res.rows.map((r) => {
        const { order_item, ...rest } = r;
        return {
          ...rest,
          item_title: (order_item as Row | null)?.title_snapshot ?? null,
        };
      }),
      meta: meta(res.count, page, limit),
    };
  }

  async reviews(sellerId: string, query: PageQueryDto) {
    const { page, limit, from, to } = pageArgs(query.page, query.limit);
    const run = (extra: string) =>
      this.supabase.client
        .from('product_reviews')
        .select(
          `id, rating, body, created_at${extra}, product:products!inner(title, seller_id)`,
          { count: 'exact' },
        )
        .eq('product.seller_id', sellerId)
        .eq('status', 'published')
        .order('created_at', { ascending: false })
        .range(from, to);
    // The reply columns arrive with pending SQL 20270101000001; without them the list still works.
    let raw = await run(', seller_reply, seller_replied_at');
    const repliesSupported = !isMissingColumn(raw.error);
    if (!repliesSupported) raw = await run('');
    const res = await soft<Row>(
      this.logger,
      'reviews list',
      Promise.resolve(raw as unknown as { data: Row[] | null; error: null }),
    );
    return {
      available: res.available,
      replies_supported: repliesSupported,
      data: res.rows.map((r) => {
        const { product, ...rest } = r;
        return {
          ...rest,
          product_title: (product as Row | null)?.title ?? null,
        };
      }),
      meta: meta(res.count, page, limit),
    };
  }

  async payouts(sellerId: string, query: PageQueryDto) {
    const { page, limit, from, to } = pageArgs(query.page, query.limit);
    const res = await soft<Row>(
      this.logger,
      'payouts list',
      this.supabase.client
        .from('seller_payouts')
        .select(
          'id, period_start, period_end, gross_inr, commission_inr, refunds_inr, tcs_inr, tds_inr, net_inr, status, paid_at, created_at',
          { count: 'exact' },
        )
        .eq('seller_id', sellerId)
        .order('period_end', { ascending: false })
        .range(from, to),
    );
    return {
      available: res.available,
      data: res.rows,
      meta: meta(res.count, page, limit),
    };
  }

  /** Who works in this store. Names are not stored on the membership row, so the list shows role and join date. */
  async team(sellerId: string, userId: string) {
    const store = await this.supabase.client
      .from('sellers')
      .select('owner_id, created_at')
      .eq('id', sellerId)
      .maybeSingle<{ owner_id: string; created_at: string }>();
    if (store.error) fail(this.logger, 'team store', store.error);
    const members = await soft<Row>(
      this.logger,
      'team members',
      this.supabase.client
        .from('seller_members')
        .select('user_id, role, status, created_at')
        .eq('seller_id', sellerId)
        .neq('status', 'removed'),
    );
    const out: Row[] = [];
    if (store.data)
      out.push({
        user_id: store.data.owner_id,
        role: 'owner',
        status: 'active',
        since: store.data.created_at,
        is_you: store.data.owner_id === userId,
      });
    for (const m of members.rows) {
      if (m.user_id === store.data?.owner_id) continue;
      out.push({
        user_id: m.user_id,
        role:
          m.role === 'admin'
            ? 'manager'
            : m.role === 'member'
              ? 'staff'
              : m.role,
        status: m.status,
        since: m.created_at,
        is_you: m.user_id === userId,
      });
    }
    return { data: out };
  }
}
