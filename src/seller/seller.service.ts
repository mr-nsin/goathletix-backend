import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase.service';
import { writeSellerAudit } from './seller.audit';
import { sellerAgreement } from './seller-agreement';
import type { ApplyDto, UpdateProfileDto } from './dto/seller.dto';
import type { KycDto } from './dto/seller-ops.dto';
import { slugify } from './seller.logic';
import {
  cleanStorefront,
  publishedOf,
  type SavedStorefront,
} from './storefront.logic';
import {
  fail,
  isMissing,
  isMissingColumn,
  isUniqueViolation,
  soft,
} from './seller.shared';
import { normaliseSellerRole } from './seller.permissions';

const STORE_COLUMNS =
  'id, name, slug, description, logo_url, website_url, contact_email, city, state, is_verified, status, fulfilment_mode, return_policy, shipping_policy, ships_from_city, ships_from_state, follower_count, product_count, rating_avg, rating_count, created_at';

type Row = Record<string, unknown>;

@Injectable()
export class SellerService {
  private readonly logger = new Logger(SellerService.name);

  constructor(private readonly supabase: SupabaseService) {}

  /** The sellers the signed-in user owns or belongs to. KYC state only; never a PAN or GSTIN. */
  async me(userId: string) {
    const owned = await this.supabase.client
      .from('sellers')
      .select('id, name, slug, status, is_verified')
      .eq('owner_id', userId);
    if (owned.error) fail(this.logger, 'me owned', owned.error);

    const memberships = await soft<{ seller_id: string; role: string }>(
      this.logger,
      'me memberships',
      this.supabase.client
        .from('seller_members')
        .select('seller_id, role')
        .eq('user_id', userId)
        .eq('status', 'active'),
    );

    const roles = new Map<string, string>();
    const stores = new Map<string, Row>();
    for (const s of (owned.data ?? []) as Row[]) {
      stores.set(String(s.id), s);
      roles.set(String(s.id), 'owner');
    }
    const extraIds = memberships.rows
      .map((m) => m.seller_id)
      .filter((id) => !stores.has(id));
    if (extraIds.length) {
      const more = await this.supabase.client
        .from('sellers')
        .select('id, name, slug, status, is_verified')
        .in('id', extraIds);
      if (more.error) fail(this.logger, 'me member sellers', more.error);
      for (const s of (more.data ?? []) as Row[]) stores.set(String(s.id), s);
    }
    for (const m of memberships.rows)
      if (!roles.has(m.seller_id)) {
        const r = normaliseSellerRole(m.role);
        if (r) roles.set(m.seller_id, r);
      }

    const ids = [...stores.keys()].filter((id) => roles.has(id));
    const kyc = new Map<string, string>();
    if (ids.length) {
      const k = await soft<{ seller_id: string; kyc_status: string }>(
        this.logger,
        'me kyc',
        this.supabase.client
          .from('seller_private')
          .select('seller_id, kyc_status')
          .in('seller_id', ids),
      );
      for (const r of k.rows) kyc.set(r.seller_id, r.kyc_status);
    }
    return {
      sellers: ids.map((id) => {
        const s = stores.get(id)!;
        return {
          id,
          name: s.name,
          slug: s.slug,
          status: s.status,
          is_verified: s.is_verified,
          role: roles.get(id),
          kyc_status: kyc.get(id) ?? 'not_started',
        };
      }),
    };
  }

  /** A signed-in user applies to sell. The store starts pending; only staff activate it. */
  async apply(userId: string, dto: ApplyDto) {
    const owned = await this.supabase.client
      .from('sellers')
      .select('id', { count: 'exact', head: true })
      .eq('owner_id', userId);
    if (owned.error) fail(this.logger, 'apply count', owned.error);
    if ((owned.count ?? 0) >= 3)
      throw new ConflictException('You already have three stores.');

    const base = slugify(dto.name);
    for (let attempt = 0; attempt < 4; attempt++) {
      const slug =
        attempt === 0
          ? base
          : `${base}-${Math.random().toString(36).slice(2, 6)}`;
      const { data, error } = await this.supabase.client
        .from('sellers')
        .insert({
          name: dto.name,
          slug,
          owner_id: userId,
          city: dto.city ?? null,
          state: dto.state ?? null,
          contact_email: dto.contact_email ?? null,
          // The service key bypasses the guard trigger, so the starting state is set here.
          status: 'pending',
          is_verified: false,
        })
        .select('id, name, slug, status')
        .single<{ id: string; name: string; slug: string; status: string }>();
      if (isUniqueViolation(error)) continue;
      if (error?.code === '23503')
        throw new BadRequestException(
          'Finish setting up your GoAthletix profile first.',
        );
      if (error || !data) return fail(this.logger, 'apply insert', error);
      await writeSellerAudit(this.supabase, {
        sellerId: data.id,
        actorUserId: userId,
        action: 'seller.apply',
        entityType: 'seller',
        entityId: data.id,
        summary: 'Applied to sell',
      });
      return { ...data, role: 'owner' };
    }
    throw new ConflictException('That store name is taken. Try another.');
  }

  async profile(sellerId: string) {
    let res = await this.supabase.client
      .from('sellers')
      .select(`${STORE_COLUMNS}, banner_url`)
      .eq('id', sellerId)
      .maybeSingle<Row>();
    if (isMissingColumn(res.error)) {
      // banner_url arrives with pending SQL 20261225000001.
      res = await this.supabase.client
        .from('sellers')
        .select(STORE_COLUMNS)
        .eq('id', sellerId)
        .maybeSingle<Row>();
    }
    if (res.error) fail(this.logger, 'profile', res.error);
    if (!res.data) throw new NotFoundException('Not found');

    const kycColumns =
      'kyc_status, kyc_verified_at, business_type, legal_name, gstin, registered_address, kyc_notes';
    const readKyc = (columns: string) =>
      this.supabase.client
        .from('seller_private')
        .select(columns)
        .eq('seller_id', sellerId)
        .limit(1);
    let kyc = await readKyc(`${kycColumns}, pan_last4`);
    // pan_last4 arrives with pending SQL 20270103000001.
    if (isMissingColumn(kyc.error)) kyc = await readKyc(kycColumns);
    if (kyc.error && !isMissing(kyc.error))
      fail(this.logger, 'profile kyc', kyc.error);
    const { gstin, ...safeKyc } = (kyc.data as Row[] | null)?.[0] ?? {
      kyc_status: 'not_started',
    };
    const bank = await soft<Row>(
      this.logger,
      'profile bank',
      this.supabase.client
        .from('seller_bank_accounts')
        .select('account_holder, bank_name, ifsc, account_last4, upi_id')
        .eq('seller_id', sellerId)
        .limit(1),
    );
    return {
      ...res.data,
      agreement: await this.agreementState(sellerId),
      banner_url: (res.data.banner_url as string | null | undefined) ?? null,
      banner_supported: 'banner_url' in res.data,
      // The GSTIN holds the PAN, so only its ends go back to the browser.
      kyc: {
        ...safeKyc,
        gstin_masked: maskGstin(gstin),
        bank: bank.rows[0] ?? null,
      },
    };
  }

  /**
   * The store's KYC for review: business details, PAN and payout account, all needed before it counts as
   * submitted. A verified store cannot rewrite it. The PAN goes to Vault through set_seller_pan and only the
   * last four digits of the account number are kept.
   */
  async submitKyc(sellerId: string, userId: string, dto: KycDto) {
    const off = () =>
      new ServiceUnavailableException(
        'Sending KYC is not switched on yet. Try again later.',
      );
    const current = await this.supabase.client
      .from('seller_private')
      .select('kyc_status, gstin, pan_last4')
      .eq('seller_id', sellerId)
      .maybeSingle<{
        kyc_status: string;
        gstin: string | null;
        pan_last4: string | null;
      }>();
    if (current.error) {
      if (isMissing(current.error)) throw off();
      fail(this.logger, 'kyc lookup', current.error);
    }
    if (current.data?.kyc_status === 'verified')
      throw new ConflictException(
        'Your details are verified. Ask GoAthletix support to change them.',
      );
    const bank = await this.supabase.client
      .from('seller_bank_accounts')
      .select('account_last4')
      .eq('seller_id', sellerId)
      .maybeSingle<{ account_last4: string }>();
    if (bank.error) {
      if (isMissing(bank.error)) throw off();
      fail(this.logger, 'kyc bank lookup', bank.error);
    }

    const bankFields = [
      dto.account_holder,
      dto.bank_name,
      dto.ifsc,
      dto.account_number,
    ];
    const bankGiven = bankFields.some(Boolean);
    if (bankGiven && !bankFields.every(Boolean))
      throw new UnprocessableEntityException(
        'Give the account holder, bank name, IFSC and account number together.',
      );
    if (!dto.pan && !current.data?.pan_last4)
      throw new UnprocessableEntityException('Add your PAN.');
    if (!bankGiven && !bank.data)
      throw new UnprocessableEntityException('Add your bank account.');

    // Before anything is written: once real terms are configured, they are accepted first.
    await this.acceptAgreement(sellerId, userId, dto.agreement_version);
    if (dto.pan) {
      const { error } = await this.supabase.client.rpc('set_seller_pan', {
        p_seller: sellerId,
        p_pan: dto.pan,
      });
      if (error) fail(this.logger, 'kyc pan', error);
    }
    if (bankGiven) {
      const { error } = await this.supabase.client
        .from('seller_bank_accounts')
        .upsert(
          {
            seller_id: sellerId,
            account_holder: dto.account_holder,
            bank_name: dto.bank_name,
            ifsc: dto.ifsc,
            // The full number is dropped here.
            account_last4: dto.account_number!.slice(-4),
            upi_id: dto.upi_id || null,
            verification_status: 'pending',
            verified_at: null,
          },
          { onConflict: 'seller_id' },
        );
      if (error) fail(this.logger, 'kyc bank', error);
    }
    const { error } = await this.supabase.client.from('seller_private').upsert(
      {
        seller_id: sellerId,
        legal_name: dto.legal_name,
        business_type: dto.business_type,
        // Left out, the number already on file stays.
        gstin: dto.gstin ?? current.data?.gstin ?? null,
        registered_address: {
          line: dto.address_line,
          city: dto.city,
          state: dto.state,
          pincode: dto.pincode,
        },
        kyc_status: 'submitted',
        kyc_notes: null,
      },
      { onConflict: 'seller_id' },
    );
    if (error) fail(this.logger, 'kyc save', error);
    await writeSellerAudit(this.supabase, {
      sellerId,
      actorUserId: userId,
      action: 'kyc.submit',
      entityType: 'seller',
      entityId: sellerId,
      summary: 'KYC sent for review',
    });
    return { kyc_status: 'submitted' };
  }

  /** The configured agreement and when this store accepted that version. */
  private async agreementState(sellerId: string) {
    const agreement = sellerAgreement();
    if (!agreement.required) return { ...agreement, accepted_at: null };
    const res = await soft<{ accepted_at: string }>(
      this.logger,
      'agreement state',
      this.supabase.client
        .from('seller_agreement_acceptances')
        .select('accepted_at')
        .eq('seller_id', sellerId)
        .eq('version', agreement.version!)
        .limit(1),
    );
    return { ...agreement, accepted_at: res.rows[0]?.accepted_at ?? null };
  }

  /** Records who accepted the configured version and when; the first acceptance is kept. No-op while a draft. */
  private async acceptAgreement(
    sellerId: string,
    userId: string,
    ticked?: string,
  ) {
    const agreement = sellerAgreement();
    if (!agreement.required) return;
    const off = () =>
      new ServiceUnavailableException(
        'Sending KYC is not switched on yet. Try again later.',
      );
    const before = await this.supabase.client
      .from('seller_agreement_acceptances')
      .select('version')
      .eq('seller_id', sellerId)
      .eq('version', agreement.version!)
      .maybeSingle();
    if (before.error) {
      if (isMissing(before.error)) throw off();
      fail(this.logger, 'agreement lookup', before.error);
    }
    if (before.data) return;
    if (ticked !== agreement.version)
      throw new UnprocessableEntityException('Accept the seller agreement.');
    const { error } = await this.supabase.client
      .from('seller_agreement_acceptances')
      .upsert(
        {
          seller_id: sellerId,
          version: agreement.version,
          accepted_by: userId,
        },
        { onConflict: 'seller_id,version', ignoreDuplicates: true },
      );
    if (error) fail(this.logger, 'agreement save', error);
    await writeSellerAudit(this.supabase, {
      sellerId,
      actorUserId: userId,
      action: 'agreement.accept',
      entityType: 'seller',
      entityId: sellerId,
      summary: `Accepted the seller agreement, version ${agreement.version}`,
    });
  }

  async updateProfile(sellerId: string, userId: string, dto: UpdateProfileDto) {
    const patch: Row = {};
    for (const [k, v] of Object.entries(dto)) if (v !== undefined) patch[k] = v;
    if (Object.keys(patch).length === 0)
      throw new BadRequestException('Nothing to change.');

    let bannerSaved = 'banner_url' in patch;
    let res = await this.supabase.client
      .from('sellers')
      .update(patch)
      .eq('id', sellerId)
      .select('id')
      .maybeSingle();
    if (isMissingColumn(res.error) && 'banner_url' in patch) {
      bannerSaved = false;
      delete patch.banner_url;
      if (Object.keys(patch).length === 0)
        throw new InternalServerErrorException(
          'The banner cannot be saved yet.',
        );
      res = await this.supabase.client
        .from('sellers')
        .update(patch)
        .eq('id', sellerId)
        .select('id')
        .maybeSingle();
    }
    if (res.error) fail(this.logger, 'profile update', res.error);
    if (!res.data) throw new NotFoundException('Not found');
    await writeSellerAudit(this.supabase, {
      sellerId,
      actorUserId: userId,
      action: 'profile.update',
      entityType: 'seller',
      entityId: sellerId,
      summary: 'Store details changed',
      changes: { fields: Object.keys(patch) },
    });
    return { saved: true, banner_saved: bannerSaved };
  }

  /** The published page and the draft. `supported` is false until SQL 20270105000002 has been applied. */
  async storefront(sellerId: string) {
    const { data, error } = await this.supabase.client
      .from('sellers')
      .select('slug, status, storefront')
      .eq('id', sellerId)
      .maybeSingle<Row>();
    if (isMissingColumn(error))
      return { supported: false, storefront: null, draft: null };
    if (error) return fail(this.logger, 'storefront', error);
    if (!data) throw new NotFoundException('Not found');
    const saved = data.storefront as SavedStorefront | null | undefined;
    return {
      supported: true,
      slug: data.slug,
      live: data.status === 'active',
      storefront: publishedOf(saved),
      draft: saved?.draft ?? null,
    };
  }

  /**
   * Publishing replaces the page and drops the draft. A draft is kept beside the published page and never shown to
   * shoppers. Null `sections` removes the draft, or restores the default page.
   */
  async saveStorefront(
    sellerId: string,
    userId: string,
    sections: unknown,
    design?: unknown,
    draft?: unknown,
  ) {
    const page = sections === null ? null : cleanStorefront(sections, design);
    const off = () =>
      new ServiceUnavailableException(
        'Saving the storefront is not switched on yet.',
      );
    let storefront: SavedStorefront | null = page;
    if (draft === true) {
      const current = await this.supabase.client
        .from('sellers')
        .select('storefront')
        .eq('id', sellerId)
        .maybeSingle<Row>();
      if (isMissingColumn(current.error)) throw off();
      if (current.error)
        return fail(this.logger, 'storefront draft', current.error);
      if (!current.data) throw new NotFoundException('Not found');
      const live = publishedOf(current.data.storefront);
      storefront = page ? { ...(live ?? {}), draft: page } : (live ?? null);
    }
    const { data, error } = await this.supabase.client
      .from('sellers')
      .update({ storefront })
      .eq('id', sellerId)
      .select('id')
      .maybeSingle();
    if (isMissingColumn(error)) throw off();
    if (error) return fail(this.logger, 'storefront save', error);
    if (!data) throw new NotFoundException('Not found');
    await writeSellerAudit(this.supabase, {
      sellerId,
      actorUserId: userId,
      action: 'profile.update',
      entityType: 'seller',
      entityId: sellerId,
      summary:
        draft === true
          ? page
            ? 'Store page draft saved'
            : 'Store page draft discarded'
          : page
            ? 'Store page published'
            : 'Store page reset to the default',
      changes: { fields: ['storefront'] },
    });
    return { saved: true, storefront: page };
  }
}

const maskGstin = (v: unknown) =>
  typeof v === 'string' && v.length === 15
    ? `${v.slice(0, 2)}${'*'.repeat(9)}${v.slice(-4)}`
    : null;
