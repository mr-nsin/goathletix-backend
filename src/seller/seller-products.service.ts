import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase.service';
import { writeSellerAudit } from './seller.audit';
import type {
  CreateProductDto,
  CreateVariantDto,
  ListProductsQueryDto,
  UpdateProductDto,
  UpdateVariantDto,
} from './dto/seller.dto';
import {
  changedReviewFields,
  isLowStock,
  missingForSubmit,
  slugify,
  statusAfterEdit,
  stockStatusFrom,
  SUBMITTABLE,
  type VariantStock,
} from './seller.logic';
import {
  fail,
  isUniqueViolation,
  meta,
  pageArgs,
  safeLike,
  soft,
} from './seller.shared';

type Row = Record<string, unknown>;

const LIST_COLUMNS =
  'id, slug, title, category, brand, price_inr, mrp_inr, image_urls, review_status, review_notes, stock_status, is_active, purchase_mode, submitted_at, updated_at, product_variants(stock_qty, reserved_qty, low_stock_threshold, is_active)';

const VARIANT_COLUMNS =
  'id, product_id, sku, option_size, option_color, price_inr, mrp_inr, stock_qty, reserved_qty, low_stock_threshold, is_active, created_at, updated_at';

/** The product fields the editor shows. Moderation internals (reviewed_by) are left out. */
const DETAIL_COLUMNS =
  'id, seller_id, slug, title, description, brand, category, price_inr, mrp_inr, image_urls, external_url, purchase_mode, stock_status, is_active, sport_types, discipline_slugs, age_categories, hsn_code, gst_rate, weight_grams, review_status, review_notes, submitted_at, reviewed_at, rating_avg, rating_count, created_at, updated_at';

@Injectable()
export class SellerProductsService {
  private readonly logger = new Logger(SellerProductsService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async list(sellerId: string, query: ListProductsQueryDto) {
    const { page, limit, from, to } = pageArgs(query.page, query.limit);
    let q = this.supabase.client
      .from('products')
      .select(LIST_COLUMNS, { count: 'exact' })
      .eq('seller_id', sellerId);
    if (query.status === 'archived') q = q.eq('is_active', false);
    else if (query.status)
      q = q.eq('is_active', true).eq('review_status', query.status);
    if (query.stock === 'low')
      q = q.eq('is_active', true).in('stock_status', ['low', 'out_of_stock']);
    const term = query.q ? safeLike(query.q) : '';
    if (term) q = q.ilike('title', `%${term}%`);
    const { data, error, count } = await q
      .order('updated_at', { ascending: false })
      .range(from, to);
    if (error) return fail(this.logger, 'products list', error);

    const all = await this.supabase.client
      .from('products')
      .select('review_status, is_active')
      .eq('seller_id', sellerId)
      .limit(5000);
    if (all.error) return fail(this.logger, 'products counts', all.error);
    const counts: Record<string, number> = { all: 0, archived: 0 };
    for (const r of (all.data ?? []) as Row[]) {
      if (r.is_active === false) counts.archived += 1;
      else {
        counts.all += 1;
        const s = String(r.review_status);
        counts[s] = (counts[s] ?? 0) + 1;
      }
    }
    return {
      data: ((data ?? []) as Row[]).map((p) => this.withStock(p)),
      meta: meta(count ?? 0, page, limit),
      counts,
    };
  }

  private withStock(p: Row) {
    const variants = (p.product_variants as VariantStock[] | null) ?? [];
    const { product_variants: _drop, ...rest } = p;
    void _drop;
    const active = variants.filter((v) => v.is_active);
    return {
      ...rest,
      variant_count: active.length,
      stock_total: active.reduce(
        (s, v) => s + (v.stock_qty - v.reserved_qty),
        0,
      ),
      reserved_total: active.reduce((s, v) => s + v.reserved_qty, 0),
      low_stock: active.some(isLowStock),
    };
  }

  /** The product when it belongs to this seller, else 404. Every route that takes a product id starts here. */
  private async own(
    sellerId: string,
    productId: string,
    columns = DETAIL_COLUMNS,
  ) {
    const { data, error } = await this.supabase.client
      .from('products')
      .select(columns)
      .eq('id', productId)
      .eq('seller_id', sellerId)
      .maybeSingle<Row>();
    if (error) return fail(this.logger, 'product lookup', error);
    if (!data) throw new NotFoundException('Not found');
    return data;
  }

  async get(sellerId: string, productId: string) {
    const product = await this.own(sellerId, productId);
    const variants = await this.variants(sellerId, productId);
    const log = await soft<Row>(
      this.logger,
      'product moderation log',
      this.supabase.client
        .from('product_moderation_log')
        .select('id, from_status, to_status, note, created_at')
        .eq('product_id', productId)
        .order('created_at', { ascending: true })
        .limit(50),
    );
    return { ...product, variants, timeline: log.rows };
  }

  private checkMoney(price: unknown, mrp: unknown) {
    if (typeof mrp === 'number' && typeof price === 'number' && mrp < price)
      throw new BadRequestException(
        'The MRP cannot be lower than the selling price.',
      );
  }

  private checkLink(mode: unknown, url: unknown) {
    if (mode !== 'checkout' && !url)
      throw new BadRequestException(
        'Add the link to your own product page, or choose checkout.',
      );
  }

  async create(sellerId: string, userId: string, dto: CreateProductDto) {
    this.checkMoney(dto.price_inr, dto.mrp_inr);
    const mode = dto.purchase_mode ?? 'external_link';
    this.checkLink(mode, dto.external_url);
    const base = slugify(dto.title);
    for (let attempt = 0; attempt < 4; attempt++) {
      const slug =
        attempt === 0
          ? base
          : `${base}-${Math.random().toString(36).slice(2, 6)}`;
      const { data, error } = await this.supabase.client
        .from('products')
        .insert({
          ...this.clean(dto),
          seller_id: sellerId,
          slug,
          purchase_mode: mode,
          // A seller never chooses the review state: it starts as a draft whatever the body says.
          review_status: 'draft',
          is_active: true,
        })
        .select(DETAIL_COLUMNS)
        .single<Row>();
      if (isUniqueViolation(error)) continue;
      if (error || !data) return fail(this.logger, 'product create', error);
      await writeSellerAudit(this.supabase, {
        sellerId,
        actorUserId: userId,
        action: 'product.create',
        entityType: 'product',
        entityId: String(data.id),
        summary: `Product "${String(data.title).slice(0, 80)}" created`,
      });
      return data;
    }
    throw new ConflictException(
      'Could not pick a unique link for this product. Change the name.',
    );
  }

  /** Only the fields a seller may write, with undefined dropped. Status, slug, seller and moderation columns never pass. */
  private clean(dto: object): Row {
    const allowed = [
      'title',
      'description',
      'brand',
      'category',
      'price_inr',
      'mrp_inr',
      'image_urls',
      'external_url',
      'purchase_mode',
      'weight_grams',
      'gst_rate',
      'hsn_code',
      'sport_types',
      'discipline_slugs',
      'age_categories',
    ];
    const out: Row = {};
    for (const k of allowed) {
      const v = (dto as Row)[k];
      if (v !== undefined) out[k] = v;
    }
    return out;
  }

  async update(
    sellerId: string,
    userId: string,
    productId: string,
    dto: UpdateProductDto,
  ) {
    const current = await this.own(sellerId, productId);
    if (current.is_active === false)
      throw new ConflictException('An archived product cannot be edited.');
    const patch = this.clean(dto);
    if (Object.keys(patch).length === 0)
      throw new BadRequestException('Nothing to change.');
    const merged = { ...current, ...patch };
    this.checkMoney(merged.price_inr, merged.mrp_inr);
    this.checkLink(merged.purchase_mode, merged.external_url);

    const changed = changedReviewFields(current, patch);
    const next = statusAfterEdit(String(current.review_status), changed);
    const reReview = next !== current.review_status;
    if (reReview) {
      patch.review_status = next;
      patch.submitted_at = new Date().toISOString();
    }
    const { data, error } = await this.supabase.client
      .from('products')
      .update(patch)
      .eq('id', productId)
      .eq('seller_id', sellerId)
      .select(DETAIL_COLUMNS)
      .maybeSingle<Row>();
    if (error) return fail(this.logger, 'product update', error);
    if (!data) throw new NotFoundException('Not found');
    await writeSellerAudit(this.supabase, {
      sellerId,
      actorUserId: userId,
      action: 'product.update',
      entityType: 'product',
      entityId: productId,
      summary: reReview
        ? 'Product edited and sent back for review'
        : 'Product edited',
      changes: { fields: Object.keys(patch), sent_for_review: reReview },
    });
    return { ...data, sent_for_review: reReview };
  }

  async submit(sellerId: string, userId: string, productId: string) {
    const seller = await this.supabase.client
      .from('sellers')
      .select('status')
      .eq('id', sellerId)
      .maybeSingle<{ status: string }>();
    if (seller.error) return fail(this.logger, 'submit seller', seller.error);
    if (seller.data?.status === 'suspended')
      throw new ForbiddenException('This store is suspended.');

    const product = await this.own(sellerId, productId);
    if (product.is_active === false)
      throw new ConflictException('An archived product cannot be submitted.');
    if (!SUBMITTABLE.includes(String(product.review_status)))
      throw new ConflictException(
        product.review_status === 'pending_review'
          ? 'This product is already in review.'
          : 'This product is already approved.',
      );
    const variants = await this.variants(sellerId, productId);
    const missing = missingForSubmit(
      product,
      variants.filter((v) => v.is_active).length,
    );
    if (missing.length)
      throw new HttpException(
        { message: `Still needed: ${missing.join(', ')}.`, missing },
        422,
      );
    const { data, error } = await this.supabase.client
      .from('products')
      .update({
        review_status: 'pending_review',
        submitted_at: new Date().toISOString(),
      })
      .eq('id', productId)
      .eq('seller_id', sellerId)
      .in('review_status', [...SUBMITTABLE])
      .select(DETAIL_COLUMNS)
      .maybeSingle<Row>();
    if (error) return fail(this.logger, 'product submit', error);
    if (!data)
      throw new ConflictException(
        'This product changed. Reload and try again.',
      );
    await writeSellerAudit(this.supabase, {
      sellerId,
      actorUserId: userId,
      action: 'product.submit',
      entityType: 'product',
      entityId: productId,
      summary: 'Product submitted for review',
    });
    return data;
  }

  async archive(sellerId: string, userId: string, productId: string) {
    const product = await this.own(sellerId, productId);
    const patch: Row = { is_active: false };
    // Archiving withdraws a product that is waiting for review.
    if (product.review_status === 'pending_review')
      patch.review_status = 'draft';
    const { data, error } = await this.supabase.client
      .from('products')
      .update(patch)
      .eq('id', productId)
      .eq('seller_id', sellerId)
      .select(DETAIL_COLUMNS)
      .maybeSingle<Row>();
    if (error) return fail(this.logger, 'product archive', error);
    if (!data) throw new NotFoundException('Not found');
    await writeSellerAudit(this.supabase, {
      sellerId,
      actorUserId: userId,
      action: 'product.archive',
      entityType: 'product',
      entityId: productId,
      summary: 'Product archived',
    });
    return data;
  }

  /** An archived product comes back as a draft, so nothing returns to sale without a review. */
  async restore(sellerId: string, userId: string, productId: string) {
    const product = await this.own(sellerId, productId);
    if (product.is_active !== false)
      throw new ConflictException('This product is not archived.');
    const { data, error } = await this.supabase.client
      .from('products')
      .update({ is_active: true, review_status: 'draft', submitted_at: null })
      .eq('id', productId)
      .eq('seller_id', sellerId)
      .select(DETAIL_COLUMNS)
      .maybeSingle<Row>();
    if (error) return fail(this.logger, 'product restore', error);
    if (!data) throw new NotFoundException('Not found');
    await writeSellerAudit(this.supabase, {
      sellerId,
      actorUserId: userId,
      action: 'product.restore',
      entityType: 'product',
      entityId: productId,
      summary: 'Archived product restored as a draft',
    });
    return data;
  }

  /* ----------------------------- variants ----------------------------- */

  async variants(sellerId: string, productId: string) {
    await this.own(sellerId, productId, 'id');
    const { data, error } = await this.supabase.client
      .from('product_variants')
      .select(VARIANT_COLUMNS)
      .eq('product_id', productId)
      .order('created_at', { ascending: true });
    if (error) return fail(this.logger, 'variants list', error);
    return (data ?? []) as unknown as {
      id: string;
      sku: string;
      is_active: boolean;
      stock_qty: number;
      reserved_qty: number;
      low_stock_threshold: number;
      price_inr: number | null;
      mrp_inr: number | null;
    }[];
  }

  /** SKUs are unique per seller (the database only guarantees it per product). */
  private async skuTaken(sellerId: string, sku: string, exceptId?: string) {
    let q = this.supabase.client
      .from('product_variants')
      .select('id, products!inner(seller_id)')
      .eq('sku', sku)
      .eq('products.seller_id', sellerId);
    if (exceptId) q = q.neq('id', exceptId);
    const { data, error } = await q.limit(1);
    if (error) return fail(this.logger, 'sku check', error);
    return (data ?? []).length > 0;
  }

  private async refreshStock(productId: string) {
    const { data } = await this.supabase.client
      .from('product_variants')
      .select('stock_qty, reserved_qty, low_stock_threshold, is_active')
      .eq('product_id', productId);
    const status = stockStatusFrom(data ?? []);
    if (status)
      await this.supabase.client
        .from('products')
        .update({ stock_status: status })
        .eq('id', productId);
  }

  /** A price change on an approved product sends it back to review; stock changes never do. */
  private async reReviewIfPriced(product: Row, priceTouched: boolean) {
    if (!priceTouched || product.review_status !== 'approved') return false;
    await this.supabase.client
      .from('products')
      .update({
        review_status: 'pending_review',
        submitted_at: new Date().toISOString(),
      })
      .eq('id', String(product.id))
      .eq('seller_id', String(product.seller_id));
    return true;
  }

  async createVariant(
    sellerId: string,
    userId: string,
    productId: string,
    dto: CreateVariantDto,
  ) {
    const product = await this.own(sellerId, productId);
    this.checkMoney(dto.price_inr, dto.mrp_inr);
    if (await this.skuTaken(sellerId, dto.sku))
      throw new ConflictException('You already use that SKU on another item.');
    const { data, error } = await this.supabase.client
      .from('product_variants')
      .insert({
        product_id: productId,
        sku: dto.sku,
        option_size: dto.option_size ?? null,
        option_color: dto.option_color ?? null,
        price_inr: dto.price_inr ?? null,
        mrp_inr: dto.mrp_inr ?? null,
        stock_qty: dto.stock_qty ?? 0,
        low_stock_threshold: dto.low_stock_threshold ?? 5,
        is_active: dto.is_active ?? true,
      })
      .select(VARIANT_COLUMNS)
      .single();
    if (isUniqueViolation(error))
      throw new ConflictException('You already use that SKU on another item.');
    if (error || !data) return fail(this.logger, 'variant create', error);
    const sent = await this.reReviewIfPriced(
      product,
      dto.price_inr != null || dto.mrp_inr != null,
    );
    await this.refreshStock(productId);
    await writeSellerAudit(this.supabase, {
      sellerId,
      actorUserId: userId,
      action: 'variant.create',
      entityType: 'variant',
      entityId: String((data as Row).id),
      summary: `Variant ${dto.sku} added`,
      changes: { sent_for_review: sent },
    });
    return { ...(data as Row), sent_for_review: sent };
  }

  private async ownVariant(
    sellerId: string,
    productId: string,
    variantId: string,
  ) {
    const { data, error } = await this.supabase.client
      .from('product_variants')
      .select(`${VARIANT_COLUMNS}, products!inner(seller_id)`)
      .eq('id', variantId)
      .eq('product_id', productId)
      .eq('products.seller_id', sellerId)
      .maybeSingle<Row>();
    if (error) return fail(this.logger, 'variant lookup', error);
    if (!data) throw new NotFoundException('Not found');
    return data;
  }

  async updateVariant(
    sellerId: string,
    userId: string,
    productId: string,
    variantId: string,
    dto: UpdateVariantDto,
  ) {
    const product = await this.own(sellerId, productId);
    const current = await this.ownVariant(sellerId, productId, variantId);
    const patch: Row = {};
    for (const [k, v] of Object.entries(dto)) if (v !== undefined) patch[k] = v;
    if (Object.keys(patch).length === 0)
      throw new BadRequestException('Nothing to change.');
    const merged = { ...current, ...patch };
    this.checkMoney(merged.price_inr, merged.mrp_inr);
    if (
      typeof merged.stock_qty === 'number' &&
      typeof merged.reserved_qty === 'number' &&
      merged.stock_qty < merged.reserved_qty
    )
      throw new BadRequestException(
        `${String(merged.reserved_qty)} are held for open orders, so stock cannot go below that.`,
      );
    if (typeof patch.sku === 'string' && patch.sku !== current.sku)
      if (await this.skuTaken(sellerId, patch.sku, variantId))
        throw new ConflictException(
          'You already use that SKU on another item.',
        );
    const { data, error } = await this.supabase.client
      .from('product_variants')
      .update(patch)
      .eq('id', variantId)
      .eq('product_id', productId)
      .select(VARIANT_COLUMNS)
      .maybeSingle();
    if (isUniqueViolation(error))
      throw new ConflictException('You already use that SKU on another item.');
    // An order took some of this stock between the check above and the write.
    if (error?.code === '23514')
      throw new ConflictException(
        'Stock cannot go below what open orders hold. Reload and try again.',
      );
    if (error) return fail(this.logger, 'variant update', error);
    if (!data) throw new NotFoundException('Not found');
    const priced =
      ('price_inr' in patch && patch.price_inr !== current.price_inr) ||
      ('mrp_inr' in patch && patch.mrp_inr !== current.mrp_inr);
    const sent = await this.reReviewIfPriced(product, priced);
    await this.refreshStock(productId);
    await writeSellerAudit(this.supabase, {
      sellerId,
      actorUserId: userId,
      action: 'variant.update',
      entityType: 'variant',
      entityId: variantId,
      summary: 'Variant changed',
      changes: { fields: Object.keys(patch), sent_for_review: sent },
    });
    return { ...(data as Row), sent_for_review: sent };
  }

  async deleteVariant(
    sellerId: string,
    userId: string,
    productId: string,
    variantId: string,
  ) {
    await this.own(sellerId, productId, 'id');
    const current = await this.ownVariant(sellerId, productId, variantId);
    if (Number(current.reserved_qty) > 0)
      throw new ConflictException(
        'Some of this stock is held for open orders. Switch it off instead.',
      );
    const { error } = await this.supabase.client
      .from('product_variants')
      .delete()
      .eq('id', variantId)
      .eq('product_id', productId);
    if (error) return fail(this.logger, 'variant delete', error);
    await this.refreshStock(productId);
    await writeSellerAudit(this.supabase, {
      sellerId,
      actorUserId: userId,
      action: 'variant.delete',
      entityType: 'variant',
      entityId: variantId,
      summary: `Variant ${String(current.sku)} removed`,
    });
    return { deleted: true };
  }
}
