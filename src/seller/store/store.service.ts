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
  soft,
  UUID_RE,
} from '../seller.shared';

type Row = Record<string, unknown>;

/** Only what a shopper may see. Never owner_id, commission, KYC or review internals. */
const STORE_COLUMNS =
  'id, name, slug, description, logo_url, website_url, contact_email, city, state, is_verified, return_policy, shipping_policy, rating_avg, rating_count';
const PRODUCT_COLUMNS =
  'id, slug, title, brand, category, price_inr, mrp_inr, image_urls, purchase_mode, external_url, stock_status, rating_avg, rating_count';
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,80}$/;

/** The public store pages. Only active stores, and only approved, live products. */
@Injectable()
export class StoreService {
  private readonly logger = new Logger(StoreService.name);

  constructor(private readonly supabase: SupabaseService) {}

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
    return { store, products: data ?? [] };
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
    };
  }

  /** The product when it is on sale in an active store. */
  private async publicProduct(slug: string, productId: string) {
    const store = await this.activeStore(slug);
    if (!UUID_RE.test(productId))
      throw new NotFoundException('Product not found');
    const { data, error } = await this.onSale(String(store.id), 'id')
      .eq('id', productId)
      .maybeSingle<Row>();
    if (error) return fail(this.logger, 'public product', error);
    if (!data) throw new NotFoundException('Product not found');
    return { sellerId: String(store.id) };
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
    const { sellerId } = await this.publicProduct(slug, productId);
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
    return { sent: true };
  }
}
