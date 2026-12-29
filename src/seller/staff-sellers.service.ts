import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase.service';
import type {
  StaffProductReviewDto,
  StaffSellerDecisionDto,
} from './dto/seller-ops.dto';
import { writeSellerAudit } from './seller.audit';
import { fail, soft } from './seller.shared';

type Row = Record<string, unknown>;

/** GoAthletix staff: approve stores and products, and answer seller help requests. */
@Injectable()
export class StaffSellersService {
  private readonly logger = new Logger(StaffSellersService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async sellers(status?: string) {
    let q = this.supabase.client
      .from('sellers')
      .select(
        'id, name, slug, status, is_verified, city, state, contact_email, website_url, created_at',
      );
    if (status) q = q.eq('status', status);
    const { data, error } = await q
      .order('created_at', { ascending: false })
      .limit(500);
    if (error) return fail(this.logger, 'staff sellers', error);
    const rows = (data ?? []) as Row[];
    const kyc = rows.length
      ? await soft<Row>(
          this.logger,
          'staff kyc',
          this.supabase.client
            .from('seller_private')
            .select(
              'seller_id, kyc_status, legal_name, business_type, gstin, registered_address',
            )
            .in(
              'seller_id',
              rows.map((r) => String(r.id)),
            ),
        )
      : { rows: [] as Row[] };
    const by = new Map(kyc.rows.map((k) => [String(k.seller_id), k]));
    return {
      data: rows.map((r) => ({
        ...r,
        kyc: by.get(String(r.id)) ?? { kyc_status: 'not_started' },
      })),
    };
  }

  async decideSeller(
    staffId: string,
    sellerId: string,
    dto: StaffSellerDecisionDto,
  ) {
    if (!dto.status && !dto.kyc_status)
      throw new BadRequestException('Nothing to change.');
    const store = await this.supabase.client
      .from('sellers')
      .select('id')
      .eq('id', sellerId)
      .maybeSingle();
    if (store.error) return fail(this.logger, 'staff seller', store.error);
    if (!store.data) throw new NotFoundException('Not found');
    if (dto.kyc_status) {
      const { data, error } = await this.supabase.client
        .from('seller_private')
        .update({
          kyc_status: dto.kyc_status,
          kyc_verified_at:
            dto.kyc_status === 'verified' ? new Date().toISOString() : null,
          kyc_notes: dto.note ?? null,
        })
        .eq('seller_id', sellerId)
        .select('seller_id');
      if (error) return fail(this.logger, 'staff kyc update', error);
      if (!data?.length)
        throw new ConflictException('This store has sent no details yet.');
    }
    const patch: Row = {};
    if (dto.status) patch.status = dto.status;
    if (dto.kyc_status) patch.is_verified = dto.kyc_status === 'verified';
    const { error } = await this.supabase.client
      .from('sellers')
      .update(patch)
      .eq('id', sellerId);
    if (error) return fail(this.logger, 'staff seller update', error);
    await writeSellerAudit(this.supabase, {
      sellerId,
      actorUserId: staffId,
      action: 'staff.store_decision',
      entityType: 'seller',
      entityId: sellerId,
      summary: 'GoAthletix updated the store status',
      changes: { status: dto.status, kyc_status: dto.kyc_status },
    });
    return { saved: true };
  }

  async productQueue() {
    const { data, error } = await this.supabase.client
      .from('products')
      .select(
        'id, seller_id, title, description, brand, category, price_inr, mrp_inr, image_urls, external_url, purchase_mode, submitted_at, sellers(name, status)',
      )
      .eq('review_status', 'pending_review')
      .eq('is_active', true)
      .order('submitted_at', { ascending: true })
      .limit(200);
    if (error) return fail(this.logger, 'staff queue', error);
    return { data: data ?? [] };
  }

  async reviewProduct(
    staffId: string,
    productId: string,
    dto: StaffProductReviewDto,
  ) {
    if (dto.decision !== 'approved' && !dto.note)
      throw new BadRequestException('Tell the seller what to change.');
    const { data, error } = await this.supabase.client
      .from('products')
      .update({
        review_status: dto.decision,
        review_notes: dto.decision === 'approved' ? null : dto.note,
        reviewed_at: new Date().toISOString(),
        reviewed_by: staffId,
      })
      .eq('id', productId)
      .eq('review_status', 'pending_review')
      .select('id, seller_id, title')
      .maybeSingle<{ id: string; seller_id: string; title: string }>();
    if (error) return fail(this.logger, 'staff review', error);
    if (!data)
      throw new ConflictException('This product is no longer waiting.');
    await writeSellerAudit(this.supabase, {
      sellerId: data.seller_id,
      actorUserId: staffId,
      action: 'staff.product_review',
      entityType: 'product',
      entityId: productId,
      summary: `GoAthletix marked "${data.title.slice(0, 80)}" ${dto.decision.replace('_', ' ')}`,
    });
    return { saved: true };
  }

  async helpQueue() {
    const res = await soft<Row>(
      this.logger,
      'staff help',
      this.supabase.client
        .from('seller_help_requests')
        .select('id, seller_id, subject, message, created_at, sellers(name)')
        .eq('status', 'open')
        .order('created_at', { ascending: true })
        .limit(200),
    );
    return { available: res.available, data: res.rows };
  }

  async replyHelp(requestId: string, reply: string) {
    const { data, error } = await this.supabase.client
      .from('seller_help_requests')
      .update({
        reply,
        status: 'answered',
        replied_at: new Date().toISOString(),
      })
      .eq('id', requestId)
      .select('id')
      .maybeSingle();
    if (error) return fail(this.logger, 'staff help reply', error);
    if (!data) throw new NotFoundException('Not found');
    return { saved: true };
  }
}
