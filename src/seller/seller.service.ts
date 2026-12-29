import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase.service';
import { writeSellerAudit } from './seller.audit';
import type { ApplyDto, UpdateProfileDto } from './dto/seller.dto';
import type { KycDto } from './dto/seller-ops.dto';
import { slugify } from './seller.logic';
import {
  fail,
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

    const kyc = await soft<Row>(
      this.logger,
      'profile kyc',
      this.supabase.client
        .from('seller_private')
        .select(
          'kyc_status, kyc_verified_at, business_type, legal_name, gstin, registered_address, kyc_notes',
        )
        .eq('seller_id', sellerId)
        .limit(1),
    );
    const { gstin, ...safeKyc } = kyc.rows[0] ?? {
      kyc_status: 'not_started',
    };
    return {
      ...res.data,
      banner_url: (res.data.banner_url as string | null | undefined) ?? null,
      banner_supported: 'banner_url' in res.data,
      // The GSTIN holds the PAN, so only its ends go back to the browser.
      kyc: { ...safeKyc, gstin_masked: maskGstin(gstin) },
    };
  }

  /** Business details for staff review. A verified store cannot rewrite them itself. */
  async submitKyc(sellerId: string, userId: string, dto: KycDto) {
    const current = await this.supabase.client
      .from('seller_private')
      .select('kyc_status, gstin')
      .eq('seller_id', sellerId)
      .maybeSingle<{ kyc_status: string; gstin: string | null }>();
    if (current.error) fail(this.logger, 'kyc lookup', current.error);
    if (current.data?.kyc_status === 'verified')
      throw new ConflictException(
        'Your details are verified. Ask GoAthletix support to change them.',
      );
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
      summary: 'Business details sent for review',
    });
    return { kyc_status: 'submitted' };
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
}

const maskGstin = (v: unknown) =>
  typeof v === 'string' && v.length === 15
    ? `${v.slice(0, 2)}${'*'.repeat(9)}${v.slice(-4)}`
    : null;
