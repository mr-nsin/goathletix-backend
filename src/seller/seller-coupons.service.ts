import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase.service';
import type { CreateCouponDto, UpdateCouponDto } from './dto/seller-ops.dto';
import { writeSellerAudit } from './seller.audit';
import { fail, isUniqueViolation, soft } from './seller.shared';

type Row = Record<string, unknown>;
const COLUMNS =
  'id, code, discount_type, discount_value, min_order_inr, max_discount_inr, usage_limit, per_user_limit, used_count, starts_at, ends_at, is_active, created_at';

/** A seller's own codes. They take effect when checkout exists; used_count is written only by checkout. */
@Injectable()
export class SellerCouponsService {
  private readonly logger = new Logger(SellerCouponsService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async list(sellerId: string) {
    const res = await soft<Row>(
      this.logger,
      'coupons list',
      this.supabase.client
        .from('coupons')
        .select(COLUMNS)
        .eq('seller_id', sellerId)
        .order('created_at', { ascending: false })
        .limit(500),
    );
    return { available: res.available, data: res.rows };
  }

  private checkDates(starts: unknown, ends: unknown) {
    if (
      typeof starts === 'string' &&
      typeof ends === 'string' &&
      Date.parse(ends) <= Date.parse(starts)
    )
      throw new BadRequestException('The end must be after the start.');
  }

  async create(sellerId: string, userId: string, dto: CreateCouponDto) {
    if (dto.discount_type === 'percent' && dto.discount_value > 90)
      throw new BadRequestException('A percentage discount is at most 90.');
    this.checkDates(dto.starts_at, dto.ends_at);
    const { data, error } = await this.supabase.client
      .from('coupons')
      .insert({
        seller_id: sellerId,
        code: dto.code,
        discount_type: dto.discount_type,
        discount_value: dto.discount_value,
        min_order_inr: dto.min_order_inr ?? 0,
        max_discount_inr: dto.max_discount_inr ?? null,
        usage_limit: dto.usage_limit ?? null,
        per_user_limit: dto.per_user_limit ?? 1,
        starts_at: dto.starts_at ?? null,
        ends_at: dto.ends_at ?? null,
        is_active: dto.is_active ?? true,
      })
      .select(COLUMNS)
      .single<Row>();
    if (isUniqueViolation(error))
      throw new ConflictException('That code is taken. Choose another.');
    if (error || !data) return fail(this.logger, 'coupon create', error);
    await writeSellerAudit(this.supabase, {
      sellerId,
      actorUserId: userId,
      action: 'coupon.create',
      entityType: 'coupon',
      entityId: String(data.id),
      summary: `Coupon ${dto.code} created`,
    });
    return data;
  }

  async update(
    sellerId: string,
    userId: string,
    couponId: string,
    dto: UpdateCouponDto,
  ) {
    const patch: Row = {};
    for (const [k, v] of Object.entries(dto)) if (v !== undefined) patch[k] = v;
    if (Object.keys(patch).length === 0)
      throw new BadRequestException('Nothing to change.');
    const current = await this.supabase.client
      .from('coupons')
      .select(COLUMNS)
      .eq('id', couponId)
      .eq('seller_id', sellerId)
      .maybeSingle<Row>();
    if (current.error) return fail(this.logger, 'coupon lookup', current.error);
    if (!current.data) throw new NotFoundException('Not found');
    const merged = { ...current.data, ...patch };
    this.checkDates(merged.starts_at, merged.ends_at);
    const { data, error } = await this.supabase.client
      .from('coupons')
      .update(patch)
      .eq('id', couponId)
      .eq('seller_id', sellerId)
      .select(COLUMNS)
      .maybeSingle<Row>();
    if (error) return fail(this.logger, 'coupon update', error);
    if (!data) throw new NotFoundException('Not found');
    await writeSellerAudit(this.supabase, {
      sellerId,
      actorUserId: userId,
      action: 'coupon.update',
      entityType: 'coupon',
      entityId: couponId,
      summary: `Coupon ${String(data.code)} changed`,
      changes: { fields: Object.keys(patch) },
    });
    return data;
  }
}
