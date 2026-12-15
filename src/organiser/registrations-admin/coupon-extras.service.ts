import {
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import type { RedemptionsQueryDto } from './dto/registrations-admin.dto';

interface DbError {
  code?: string;
  message: string;
}

interface RedemptionRow {
  order_id: string;
  amount_inr: number;
  redeemed_at: string;
  orders: { order_number: string } | null;
}

/** `jane.doe@example.com` becomes `j***@e***.com`. */
export function maskEmail(email: string | null | undefined): string | null {
  if (!email || !email.includes('@')) return null;
  const [local, domain] = email.split('@');
  const dot = domain.lastIndexOf('.');
  const host = dot > 0 ? domain.slice(0, dot) : domain;
  const tld = dot > 0 ? domain.slice(dot) : '';
  return `${local.slice(0, 1)}***@${host.slice(0, 1)}***${tld}`;
}

@Injectable()
export class CouponExtrasService {
  private readonly logger = new Logger(CouponExtrasService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async redemptions(
    organizerId: string,
    couponId: string,
    query: RedemptionsQueryDto,
  ) {
    const coupon = await this.supabase.client
      .from('coupons')
      .select('id')
      .eq('id', couponId)
      .eq('organizer_id', organizerId)
      .maybeSingle();
    if (coupon.error) this.fail('coupon', coupon.error);
    if (!coupon.data) throw new NotFoundException('Coupon not found');

    const page = query.page ?? 1;
    const limit = query.limit ?? 25;
    const { data, error, count } = await this.supabase.client
      .from('coupon_redemptions')
      .select('order_id, amount_inr, redeemed_at, orders(order_number)', {
        count: 'exact',
      })
      .eq('coupon_id', couponId)
      .order('redeemed_at', { ascending: false })
      .range((page - 1) * limit, page * limit - 1);
    if (error) this.fail('redemptions', error);
    const rows = (data ?? []) as unknown as RedemptionRow[];

    const emails = new Map<string, string | null>();
    if (rows.length > 0) {
      const tickets = await this.supabase.client
        .from('tickets')
        .select('order_id, attendee_email')
        .in(
          'order_id',
          rows.map((r) => r.order_id),
        );
      if (tickets.error) this.fail('buyers', tickets.error);
      for (const t of (tickets.data ?? []) as {
        order_id: string;
        attendee_email: string | null;
      }[]) {
        if (!emails.has(t.order_id)) emails.set(t.order_id, t.attendee_email);
      }
    }

    const total = count ?? 0;
    return {
      data: rows.map((r) => ({
        orderNumber: r.orders?.order_number ?? null,
        amountInr: r.amount_inr,
        redeemedAt: r.redeemed_at,
        buyerEmail: maskEmail(emails.get(r.order_id)),
      })),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  /**
   * Public: does this code work for this event? Resolved with resolve_coupon (event coupon, then
   * organiser-wide, then platform-wide), never by code alone. Every failure answers the same way so
   * the endpoint cannot be used to learn which codes exist.
   */
  async validate(eventId: string, code: string) {
    const resolved = await this.supabase.client.rpc('resolve_coupon', {
      p_event: eventId,
      p_code: code,
    });
    if (resolved.error) this.fail('resolve', resolved.error);
    const couponId = resolved.data as string | null;
    if (!couponId) return { valid: false };

    const { data, error } = await this.supabase.client
      .from('coupons')
      .select(
        'discount_type, discount_value, usage_limit, used_count, ends_at, is_active',
      )
      .eq('id', couponId)
      .maybeSingle<{
        discount_type: string;
        discount_value: number;
        usage_limit: number | null;
        used_count: number;
        ends_at: string | null;
        is_active: boolean;
      }>();
    if (error) this.fail('coupon', error);
    if (
      !data ||
      !data.is_active ||
      (data.ends_at && new Date(data.ends_at).getTime() < Date.now()) ||
      (data.usage_limit !== null && data.used_count >= data.usage_limit)
    ) {
      return { valid: false };
    }
    return {
      valid: true,
      discountType: data.discount_type,
      discountValue: data.discount_value,
    };
  }

  private fail(action: string, error: DbError): never {
    this.logger.error(`${action} -> ${error.message}`);
    throw new InternalServerErrorException('Could not complete that request');
  }
}
