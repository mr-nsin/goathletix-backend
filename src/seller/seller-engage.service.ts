import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase.service';
import type { AnswerDto, HelpDto } from './dto/seller-ops.dto';
import { writeSellerAudit } from './seller.audit';
import { isLowStock, type VariantStock } from './seller.logic';
import { fail, isMissing, meta, pageArgs, soft } from './seller.shared';

type Row = Record<string, unknown>;

export interface SellerNote {
  id: string;
  kind:
    'order' | 'return' | 'question' | 'review' | 'product' | 'stock' | 'help';
  title: string;
  detail: string;
  at: string;
  href: string;
}

const switchedOff = () =>
  new ServiceUnavailableException('This is not switched on yet.');

/** Reviews replies, shopper questions, views and clicks, activity log, notifications and help. */
@Injectable()
export class SellerEngageService {
  private readonly logger = new Logger(SellerEngageService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async reply(
    sellerId: string,
    userId: string,
    reviewId: string,
    reply: string | null,
  ) {
    const found = await this.supabase.client
      .from('product_reviews')
      .select('id, product:products!inner(seller_id)')
      .eq('id', reviewId)
      .eq('product.seller_id', sellerId)
      .maybeSingle();
    if (found.error) return fail(this.logger, 'review lookup', found.error);
    if (!found.data) throw new NotFoundException('Not found');
    const { error } = await this.supabase.client
      .from('product_reviews')
      .update({
        seller_reply: reply,
        seller_replied_at: reply ? new Date().toISOString() : null,
      })
      .eq('id', reviewId);
    if (error) {
      if (isMissing(error)) throw switchedOff();
      return fail(this.logger, 'review reply', error);
    }
    await writeSellerAudit(this.supabase, {
      sellerId,
      actorUserId: userId,
      action: 'review.reply',
      entityType: 'product_review',
      entityId: reviewId,
      summary: reply ? 'Replied to a review' : 'Removed a review reply',
    });
    return { saved: true };
  }

  async questions(sellerId: string) {
    const res = await soft<Row>(
      this.logger,
      'questions list',
      this.supabase.client
        .from('product_questions')
        .select(
          'id, question, answer, status, created_at, answered_at, product:products(title)',
        )
        .eq('seller_id', sellerId)
        .order('created_at', { ascending: false })
        .limit(500),
    );
    return {
      available: res.available,
      data: res.rows.map(({ product, ...rest }) => ({
        ...rest,
        product_title: (product as Row | null)?.title ?? null,
      })),
    };
  }

  async answer(
    sellerId: string,
    userId: string,
    questionId: string,
    dto: AnswerDto,
  ) {
    const patch: Row = {};
    if (dto.answer !== undefined) {
      patch.answer = dto.answer;
      patch.answered_at = new Date().toISOString();
      patch.status = 'answered';
    }
    if (dto.status !== undefined) patch.status = dto.status;
    if (Object.keys(patch).length === 0)
      throw new BadRequestException('Nothing to change.');
    const { data, error } = await this.supabase.client
      .from('product_questions')
      .update(patch)
      .eq('id', questionId)
      .eq('seller_id', sellerId)
      .select('id, status, answer')
      .maybeSingle();
    if (error) {
      if (isMissing(error)) throw switchedOff();
      return fail(this.logger, 'question update', error);
    }
    if (!data) throw new NotFoundException('Not found');
    await writeSellerAudit(this.supabase, {
      sellerId,
      actorUserId: userId,
      action: 'question.update',
      entityType: 'product_question',
      entityId: questionId,
      summary: dto.answer ? 'Answered a question' : 'Question status changed',
    });
    return data;
  }

  /** Views and clicks of this store's products on the public pages. */
  async insights(sellerId: string, days = 30, now = new Date()) {
    const since = new Date(now.getTime() - (days - 1) * 86_400_000)
      .toISOString()
      .slice(0, 10);
    type Stat = {
      product_id: string;
      day: string;
      impressions: number;
      clicks: number;
      products: { title: string } | null;
    };
    const raw = await soft<Row>(
      this.logger,
      'insights',
      this.supabase.client
        .from('product_daily_stats')
        .select(
          'product_id, day, impressions, clicks, products!inner(title, seller_id)',
        )
        .eq('products.seller_id', sellerId)
        .gte('day', since)
        .limit(10000),
    );
    const res = {
      available: raw.available,
      rows: raw.rows as unknown as Stat[],
    };
    const series = new Map<
      string,
      { day: string; views: number; clicks: number }
    >();
    for (let i = days - 1; i >= 0; i--) {
      const day = new Date(now.getTime() - i * 86_400_000)
        .toISOString()
        .slice(0, 10);
      series.set(day, { day, views: 0, clicks: 0 });
    }
    const products = new Map<
      string,
      { id: string; title: string; views: number; clicks: number }
    >();
    for (const r of res.rows) {
      const slot = series.get(r.day);
      if (!slot) continue;
      slot.views += r.impressions;
      slot.clicks += r.clicks;
      const p = products.get(r.product_id) ?? {
        id: r.product_id,
        title: r.products?.title ?? 'Product',
        views: 0,
        clicks: 0,
      };
      p.views += r.impressions;
      p.clicks += r.clicks;
      products.set(r.product_id, p);
    }
    const list = [...products.values()].sort(
      (a, b) => b.views - a.views || b.clicks - a.clicks,
    );
    return {
      available: res.available,
      days,
      views: list.reduce((s, p) => s + p.views, 0),
      clicks: list.reduce((s, p) => s + p.clicks, 0),
      series: [...series.values()],
      products: list,
    };
  }

  async audit(sellerId: string, pageNo?: number, limitNo?: number) {
    const { page, limit, from, to } = pageArgs(pageNo, limitNo);
    const res = await soft<Row>(
      this.logger,
      'audit list',
      this.supabase.client
        .from('seller_audit_log')
        .select('id, actor_user_id, action, entity_type, summary, created_at', {
          count: 'exact',
        })
        .eq('seller_id', sellerId)
        .order('created_at', { ascending: false })
        .range(from, to),
    );
    return {
      available: res.available,
      data: res.rows,
      meta: meta(res.count, page, limit),
    };
  }

  async help(sellerId: string) {
    const res = await soft<Row>(
      this.logger,
      'help list',
      this.supabase.client
        .from('seller_help_requests')
        .select('id, subject, message, status, reply, replied_at, created_at')
        .eq('seller_id', sellerId)
        .order('created_at', { ascending: false })
        .limit(100),
    );
    return { available: res.available, data: res.rows };
  }

  async askHelp(sellerId: string, userId: string, dto: HelpDto) {
    const open = await this.supabase.client
      .from('seller_help_requests')
      .select('id', { count: 'exact', head: true })
      .eq('seller_id', sellerId)
      .eq('status', 'open');
    if (open.error) {
      if (isMissing(open.error)) throw switchedOff();
      return fail(this.logger, 'help count', open.error);
    }
    if ((open.count ?? 0) >= 10)
      throw new BadRequestException(
        'You have ten open requests. Wait for a reply first.',
      );
    const { data, error } = await this.supabase.client
      .from('seller_help_requests')
      .insert({
        seller_id: sellerId,
        user_id: userId,
        subject: dto.subject,
        message: dto.message,
      })
      .select('id, subject, message, status, reply, replied_at, created_at')
      .single();
    if (error) {
      if (isMissing(error)) throw switchedOff();
      return fail(this.logger, 'help create', error);
    }
    return data;
  }

  /** The bell: built from the store's own rows, newest first. No table of its own. */
  async notifications(sellerId: string, now = new Date()) {
    const since = new Date(now.getTime() - 30 * 86_400_000).toISOString();
    const db = this.supabase.client;
    const read = <T>(label: string, q: Parameters<typeof soft<T>>[2]) =>
      soft<T>(this.logger, label, q);
    const [products, orders, returns, questions, reviews, help] =
      await Promise.all([
        read<Row>(
          'notes products',
          db
            .from('products')
            .select(
              'id, title, review_status, reviewed_at, updated_at, is_active, product_variants(stock_qty, reserved_qty, low_stock_threshold, is_active)',
            )
            .eq('seller_id', sellerId)
            .eq('is_active', true)
            .limit(2000),
        ),
        read<Row>(
          'notes orders',
          db
            .from('seller_orders')
            .select('id, total_inr, created_at')
            .eq('seller_id', sellerId)
            .eq('status', 'pending')
            .gte('created_at', since)
            .limit(50),
        ),
        read<Row>(
          'notes returns',
          db
            .from('return_requests')
            .select(
              'id, reason, created_at, order_item:order_items!inner(title_snapshot, seller_order:seller_orders!inner(seller_id))',
            )
            .eq('order_item.seller_order.seller_id', sellerId)
            .eq('status', 'requested')
            .limit(50),
        ),
        read<Row>(
          'notes questions',
          db
            .from('product_questions')
            .select('id, question, created_at')
            .eq('seller_id', sellerId)
            .eq('status', 'open')
            .limit(50),
        ),
        read<Row>(
          'notes reviews',
          db
            .from('product_reviews')
            .select('id, rating, created_at, products!inner(title, seller_id)')
            .eq('products.seller_id', sellerId)
            .eq('status', 'published')
            .gte('created_at', since)
            .limit(50),
        ),
        read<Row>(
          'notes help',
          db
            .from('seller_help_requests')
            .select('id, subject, replied_at')
            .eq('seller_id', sellerId)
            .eq('status', 'answered')
            .gte('replied_at', since)
            .limit(20),
        ),
      ]);

    const items: SellerNote[] = [];
    const push = (
      kind: SellerNote['kind'],
      id: unknown,
      title: string,
      detail: unknown,
      at: unknown,
      href: string,
    ) =>
      items.push({
        id: `${kind}:${String(id)}`,
        kind,
        title,
        detail: (typeof detail === 'string' ? detail : '').slice(0, 140),
        at: String(at),
        href,
      });
    for (const p of products.rows) {
      const href = `/seller/products/${String(p.id)}`;
      const status = String(p.review_status);
      if (typeof p.reviewed_at === 'string' && p.reviewed_at >= since) {
        const title =
          status === 'approved'
            ? 'Product approved'
            : status === 'rejected'
              ? 'Product rejected'
              : status === 'changes_requested'
                ? 'Changes needed on a product'
                : null;
        if (title) push('product', p.id, title, p.title, p.reviewed_at, href);
      }
      const variants = (p.product_variants as VariantStock[] | null) ?? [];
      if (variants.some(isLowStock))
        push('stock', p.id, 'Stock running low', p.title, p.updated_at, href);
    }
    for (const o of orders.rows)
      push(
        'order',
        o.id,
        'New order',
        `Rs ${String(o.total_inr)}`,
        o.created_at,
        '/seller/orders',
      );
    for (const r of returns.rows)
      push(
        'return',
        r.id,
        'Return requested',
        r.reason,
        r.created_at,
        '/seller/returns',
      );
    for (const q of questions.rows)
      push(
        'question',
        q.id,
        'A shopper asked a question',
        q.question,
        q.created_at,
        '/seller/questions',
      );
    for (const r of reviews.rows)
      push(
        'review',
        r.id,
        `New ${String(r.rating)} star review`,
        (r.products as Row | null)?.title,
        r.created_at,
        '/seller/reviews',
      );
    for (const h of help.rows)
      push(
        'help',
        h.id,
        'GoAthletix replied',
        h.subject,
        h.replied_at,
        '/seller/help',
      );
    items.sort((a, b) => b.at.localeCompare(a.at));
    return { items: items.slice(0, 30) };
  }
}
