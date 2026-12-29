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
import { SellerMailService } from './seller-mail.service';
import { fail, isMissing, soft } from './seller.shared';

type Row = Record<string, unknown>;

/** GoAthletix staff: approve stores and products, and answer seller help requests. */
@Injectable()
export class StaffSellersService {
  private readonly logger = new Logger(StaffSellersService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly mail?: SellerMailService,
  ) {}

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
            // Every column is read server side; only the listed ones are passed on.
            .select('*')
            .in(
              'seller_id',
              rows.map((r) => String(r.id)),
            ),
        )
      : { rows: [] as Row[] };
    const banks = rows.length
      ? await soft<Row>(
          this.logger,
          'staff bank',
          this.supabase.client
            .from('seller_bank_accounts')
            .select(
              'seller_id, account_holder, bank_name, ifsc, account_last4, upi_id',
            )
            .in(
              'seller_id',
              rows.map((r) => String(r.id)),
            ),
        )
      : { rows: [] as Row[] };
    const bankBy = new Map(banks.rows.map((b) => [String(b.seller_id), b]));
    const by = new Map(
      kyc.rows.map((k) => [
        String(k.seller_id),
        {
          kyc_status: k.kyc_status,
          legal_name: k.legal_name,
          business_type: k.business_type,
          gstin: k.gstin,
          registered_address: k.registered_address,
          pan_last4: k.pan_last4 ?? null,
          bank: bankBy.get(String(k.seller_id)) ?? null,
        },
      ]),
    );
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
      .select('id, status')
      .eq('id', sellerId)
      .maybeSingle<{ id: string; status: string }>();
    if (store.error) return fail(this.logger, 'staff seller', store.error);
    if (!store.data) throw new NotFoundException('Not found');
    // A store goes live only after its KYC is complete and verified, in this request or before it.
    if (dto.status === 'active' || dto.kyc_status === 'verified')
      await this.requireKyc(sellerId, dto.kyc_status);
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
    // Rejecting the KYC of a live store takes it offline.
    else if (dto.kyc_status === 'rejected' && store.data.status === 'active')
      patch.status = 'suspended';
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
      changes: { status: patch.status, kyc_status: dto.kyc_status },
    });
    // Not awaited: mail never delays or fails the decision.
    if (dto.kyc_status)
      void this.mail?.kycResult(
        sellerId,
        dto.kyc_status as 'verified' | 'rejected',
        dto.note,
      );
    if (
      patch.status !== store.data.status &&
      (patch.status === 'active' || patch.status === 'suspended')
    )
      void this.mail?.storeStatus(sellerId, patch.status, dto.note);
    return { saved: true };
  }

  /** Refuses unless legal name, PAN and bank account are on file and the KYC is (being) verified. */
  private async requireKyc(sellerId: string, deciding?: string) {
    const missing = () =>
      new ConflictException(
        'Verify the KYC details before approving this store.',
      );
    const kyc = await this.supabase.client
      .from('seller_private')
      .select('kyc_status, legal_name, pan_last4')
      .eq('seller_id', sellerId)
      .maybeSingle<{
        kyc_status: string;
        legal_name: string | null;
        pan_last4: string | null;
      }>();
    const bank = await this.supabase.client
      .from('seller_bank_accounts')
      .select('seller_id')
      .eq('seller_id', sellerId)
      .maybeSingle<{ seller_id: string }>();
    const error = kyc.error ?? bank.error;
    if (error) {
      // Fail closed: without the KYC tables no store can be approved.
      if (isMissing(error))
        throw new ConflictException(
          'Apply the seller KYC database script (20270103000001) before approving stores.',
        );
      return fail(this.logger, 'staff kyc check', error);
    }
    if ((deciding ?? kyc.data?.kyc_status) !== 'verified') throw missing();
    if (!kyc.data?.legal_name || !kyc.data.pan_last4 || !bank.data)
      throw new ConflictException(
        'This store has not sent its PAN and bank details yet.',
      );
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
    void this.mail?.productReview(
      data.seller_id,
      { id: productId, title: data.title },
      dto.decision as 'approved' | 'rejected' | 'changes_requested',
      dto.note,
    );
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
