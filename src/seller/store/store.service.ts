import {
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import {
  fail,
  isMissing,
  isMissingColumn,
  meta,
  pageArgs,
  safeLike,
  soft,
  UUID_RE,
} from '../seller.shared';
import { SellerMailService } from '../seller-mail.service';
import { publishedOf } from '../storefront.logic';
import type { ShopQueryDto } from '../dto/seller-ops.dto';

type Row = Record<string, unknown>;

/** Only what a shopper may see. Never owner_id, commission, KYC or review internals. */
const STORE_COLUMNS =
  'id, name, slug, description, logo_url, website_url, contact_email, city, state, is_verified, return_policy, shipping_policy, ships_from_city, ships_from_state, rating_avg, rating_count';
const PRODUCT_COLUMNS =
  'id, slug, title, brand, category, price_inr, mrp_inr, image_urls, purchase_mode, external_url, stock_status, rating_avg, rating_count, sport_types, age_categories';
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,80}$/;

/** The public store pages. Only active stores, and only approved, live products. */
@Injectable()
export class StoreService {
  private readonly logger = new Logger(StoreService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly mail?: SellerMailService,
  ) {}

  private async activeStore(slug: string) {
    if (!SLUG_RE.test(slug)) throw new NotFoundException('Store not found');
    const run = (columns: string) =>
      this.supabase.client
        .from('sellers')
        .select(columns)
        .eq('slug', slug)
        .eq('status', 'active')
        .maybeSingle<Row>();
    let res = await run(`${STORE_COLUMNS}, banner_url`);
    if (isMissingColumn(res.error)) res = await run(STORE_COLUMNS);
    if (res.error) return fail(this.logger, 'store lookup', res.error);
    if (!res.data) throw new NotFoundException('Store not found');
    return res.data;
  }

  private onSale(sellerId: string, columns: string) {
    return this.supabase.client
      .from('products')
      .select(columns)
      .eq('seller_id', sellerId)
      .eq('is_active', true)
      .eq('review_status', 'approved');
  }

  async store(slug: string) {
    const store = await this.activeStore(slug);
    const { data, error } = await this.onSale(String(store.id), PRODUCT_COLUMNS)
      .order('updated_at', { ascending: false })
      .limit(200);
    if (error) return fail(this.logger, 'store products', error);
    // The seller's own layout; without it (or before its SQL) the page shows the default one.
    const layout = await this.supabase.client
      .from('sellers')
      .select('storefront')
      .eq('id', String(store.id))
      .maybeSingle<Row>();
    return {
      store,
      products: data ?? [],
      // Never the draft.
      storefront: layout.error ? null : publishedOf(layout.data?.storefront),
    };
  }

  /** Every approved, live product of every active store: the public catalogue. */
  async shop(query: ShopQueryDto) {
    const { page, limit, from, to } = pageArgs(query.page, query.limit ?? 24);
    let q = this.supabase.client
      .from('products')
      .select(`${PRODUCT_COLUMNS}, sellers!inner(name, slug, status)`, {
        count: 'exact',
      })
      .eq('sellers.status', 'active')
      .eq('is_active', true)
      .eq('review_status', 'approved');
    if (query.category) q = q.eq('category', query.category);
    if (query.sport) q = q.contains('sport_types', [query.sport]);
    if (query.age) q = q.contains('age_categories', [query.age]);
    const text = safeLike(query.q ?? '');
    if (text) q = q.or(`title.ilike.%${text}%,brand.ilike.%${text}%`);
    const { data, error, count } = await q
      .order('updated_at', { ascending: false })
      .range(from, to);
    if (error) return fail(this.logger, 'shop', error);
    const rows = (data ?? []) as unknown as (Row & {
      sellers: { name: string; slug: string };
    })[];
    return {
      data: rows.map(({ sellers, ...p }) => ({
        ...p,
        store: { name: sellers.name, slug: sellers.slug },
      })),
      meta: meta(count ?? 0, page, limit),
    };
  }

  async product(slug: string, productSlug: string) {
    const store = await this.activeStore(slug);
    if (!SLUG_RE.test(productSlug))
      throw new NotFoundException('Product not found');
    const { data, error } = await this.onSale(
      String(store.id),
      `${PRODUCT_COLUMNS}, description, product_variants(option_size, option_color, price_inr, stock_qty, reserved_qty, is_active)`,
    )
      .eq('slug', productSlug)
      .maybeSingle<Row>();
    if (error) return fail(this.logger, 'store product', error);
    if (!data) throw new NotFoundException('Product not found');
    const { product_variants, ...product } = data;
    const options = ((product_variants as Row[] | null) ?? [])
      .filter((v) => v.is_active)
      .map((v) => ({
        size: v.option_size,
        color: v.option_color,
        price_inr: v.price_inr,
        // Shoppers see yes or no, never the count.
        in_stock: Number(v.stock_qty) - Number(v.reserved_qty) > 0,
      }));
    const questions = await soft<Row>(
      this.logger,
      'store questions',
      this.supabase.client
        .from('product_questions')
        .select('id, question, answer, answered_at')
        .eq('product_id', String(product.id))
        .eq('status', 'answered')
        .order('answered_at', { ascending: false })
        .limit(30),
    );
    return {
      store,
      product: { ...product, options },
      questions: questions.rows,
      questions_open: questions.available,
      reviews: await this.publicReviews(String(product.id)),
    };
  }

  /** Published reviews with the store's public reply. No shopper ids or names. */
  private async publicReviews(productId: string) {
    const run = (extra: string) =>
      this.supabase.client
        .from('product_reviews')
        .select(`id, rating, body, created_at${extra}`)
        .eq('product_id', productId)
        .eq('status', 'published')
        .order('created_at', { ascending: false })
        .limit(30);
    // The reply columns arrive with pending SQL 20270101000001.
    let res = await run(', seller_reply');
    if (isMissingColumn(res.error)) res = await run('');
    if (res.error) {
      // Reviews are extra on this page: the product still shows without them.
      if (!isMissing(res.error))
        this.logger.error(`store reviews -> ${res.error.code ?? 'error'}`);
      return [];
    }
    return (res.data ?? []) as unknown as Row[];
  }

  /** The product when it is on sale in an active store. */
  private async publicProduct(slug: string, productId: string) {
    const store = await this.activeStore(slug);
    if (!UUID_RE.test(productId))
      throw new NotFoundException('Product not found');
    const { data, error } = await this.onSale(String(store.id), 'id, title')
      .eq('id', productId)
      .maybeSingle<Row>();
    if (error) return fail(this.logger, 'public product', error);
    if (!data) throw new NotFoundException('Product not found');
    return {
      sellerId: String(store.id),
      title: typeof data.title === 'string' ? data.title : '',
    };
  }

  /** Counts a view or a click. A counting failure never reaches the shopper. */
  async track(slug: string, productId: string, metric: string) {
    await this.publicProduct(slug, productId);
    const { error } = await this.supabase.client.rpc('record_product_stat', {
      p_product_id: productId,
      p_metric: metric,
    });
    if (error) this.logger.error(`track -> ${error.code ?? 'error'}`);
    return { ok: true };
  }

  async ask(slug: string, productId: string, userId: string, question: string) {
    const { sellerId, title } = await this.publicProduct(slug, productId);
    const off = () =>
      new ServiceUnavailableException('Questions are not switched on yet.');
    const open = await this.supabase.client
      .from('product_questions')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('status', 'open');
    if (open.error) {
      if (isMissing(open.error)) throw off();
      return fail(this.logger, 'ask count', open.error);
    }
    if ((open.count ?? 0) >= 5)
      return { sent: false, message: 'Wait for your earlier questions first.' };
    const { error } = await this.supabase.client
      .from('product_questions')
      .insert({
        seller_id: sellerId,
        product_id: productId,
        user_id: userId,
        question,
      });
    if (error) {
      if (isMissing(error)) throw off();
      if (error.code === '23503')
        return {
          sent: false,
          message: 'Finish setting up your GoAthletix profile first.',
        };
      return fail(this.logger, 'ask insert', error);
    }
    void this.mail?.newQuestion(sellerId, title, question);
    return { sent: true };
  }
}
