import {
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
  UnprocessableEntityException,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { writeAudit } from './audit-log';
import type {
  SetAddressDto,
  SetBankDto,
  SetCompanyDto,
  SetGstDto,
  SetPanDto,
  UpdateProfileDto,
} from './dto/verification.dto';
import {
  last4,
  missingForSubmit,
  sectionStatuses,
  type ReadinessInput,
} from './verification.logic';

/** Explicit columns: `pan` and `pan_secret_id` are never selected. */
const PRIVATE_COLUMNS =
  'legal_name, business_type, gstin, gst_legal_name, pan_last4, registered_address, kyc_status, kyc_verified_at, lite_verified_at';
const BANK_COLUMNS =
  'account_holder, bank_name, ifsc, account_last4, upi_id, verification_status, verified_at';
const DETAIL_COLUMNS =
  'declared_org_type, event_types, events_organised, events_per_year, registration_number, signatory_name, signatory_designation';

interface DbError {
  code?: string;
  message: string;
}

interface PrivateRow {
  legal_name: string | null;
  business_type: string | null;
  gstin: string | null;
  gst_legal_name: string | null;
  pan_last4: string | null;
  registered_address: unknown;
  kyc_status: string;
  kyc_verified_at: string | null;
  lite_verified_at: string | null;
}

interface BankRow {
  account_holder: string;
  bank_name: string;
  ifsc: string;
  account_last4: string;
  upi_id: string | null;
  verification_status: string;
  verified_at: string | null;
}

interface DetailRow {
  declared_org_type: string | null;
  event_types: string[];
  events_organised: number | null;
  events_per_year: number | null;
  registration_number: string | null;
  signatory_name: string | null;
  signatory_designation: string | null;
}

/**
 * Organiser verification ("path to verified"). Sensitive values: the full PAN goes only to the
 * set_organizer_pan RPC (Vault) and the full account number is reduced to its last four digits before
 * anything is stored. Neither is ever logged, audited or returned. Callers must already have passed
 * OrganiserManagerGuard for `organizerId`.
 */
@Injectable()
export class VerificationService {
  private readonly logger = new Logger(VerificationService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async get(organizerId: string) {
    const [priv, bank, details] = await this.load(organizerId);
    const input = this.readiness(priv, bank, details);
    return {
      kycStatus: priv?.kyc_status ?? 'not_started',
      kycVerifiedAt: priv?.kyc_verified_at ?? null,
      liteVerifiedAt: priv?.lite_verified_at ?? null,
      sections: sectionStatuses(input),
      missingForSubmit: missingForSubmit(input),
      readyToSubmit: missingForSubmit(input).length === 0,
      legalName: priv?.legal_name ?? null,
      businessType: priv?.business_type ?? null,
      pan: { onFile: input.panOnFile, last4: priv?.pan_last4 ?? null },
      address: priv?.registered_address ?? null,
      gst: {
        gstin: priv?.gstin ?? null,
        legalName: priv?.gst_legal_name ?? null,
      },
      bank: bank
        ? {
            accountHolder: bank.account_holder,
            bankName: bank.bank_name,
            ifsc: bank.ifsc,
            accountLast4: bank.account_last4,
            upiId: bank.upi_id,
            verificationStatus: bank.verification_status,
            verifiedAt: bank.verified_at,
          }
        : null,
      company: {
        registrationNumber: details?.registration_number ?? null,
        signatoryName: details?.signatory_name ?? null,
        signatoryDesignation: details?.signatory_designation ?? null,
      },
      profile: {
        declaredOrgType: details?.declared_org_type ?? null,
        eventTypes: details?.event_types ?? [],
        eventsOrganised: details?.events_organised ?? null,
        eventsPerYear: details?.events_per_year ?? null,
      },
    };
  }

  async updateProfile(
    organizerId: string,
    actorId: string,
    dto: UpdateProfileDto,
  ) {
    const patch = this.compact({
      declared_org_type: dto.declaredOrgType,
      event_types: dto.eventTypes,
      events_organised: dto.eventsOrganised,
      events_per_year: dto.eventsPerYear,
    });
    await this.upsertDetails(organizerId, patch);
    await this.audit(organizerId, actorId, 'verification.profile', patch);
    return { saved: true };
  }

  async setPan(organizerId: string, actorId: string, dto: SetPanDto) {
    await this.ensurePrivate(organizerId);
    if (dto.legalName) {
      const { error } = await this.supabase.client
        .from('organizer_private')
        .update({ legal_name: dto.legalName })
        .eq('organizer_id', organizerId);
      if (error) this.fail('legal name', error);
    }
    const { error } = await this.supabase.client.rpc('set_organizer_pan', {
      p_organizer: organizerId,
      p_pan: dto.pan,
    });
    // The error text is never forwarded: it is logged by code only.
    if (error) this.fail('set pan', error);
    await this.audit(organizerId, actorId, 'verification.pan', {
      fields: ['pan'],
      legalName: dto.legalName ? 'changed' : undefined,
    });
    return { saved: true, panLast4: last4(dto.pan) };
  }

  async setAddress(organizerId: string, actorId: string, dto: SetAddressDto) {
    await this.ensurePrivate(organizerId);
    const { error } = await this.supabase.client
      .from('organizer_private')
      .update({
        registered_address: {
          line1: dto.line1,
          line2: dto.line2 ?? null,
          city: dto.city,
          state: dto.state,
          pincode: dto.pincode,
        },
      })
      .eq('organizer_id', organizerId);
    if (error) this.fail('address', error);
    await this.audit(organizerId, actorId, 'verification.address', {
      fields: ['registered_address'],
    });
    return { saved: true };
  }

  async setBank(organizerId: string, actorId: string, dto: SetBankDto) {
    const row = {
      account_holder: dto.accountHolder,
      bank_name: dto.bankName,
      ifsc: dto.ifsc,
      // The full number is dropped here; only the last four digits are kept.
      account_last4: last4(dto.accountNumber),
      upi_id: dto.upiId ?? null,
    };
    const existing = await this.supabase.client
      .from('organizer_bank_accounts')
      .select('id')
      .eq('organizer_id', organizerId)
      .eq('is_primary', true)
      .maybeSingle<{ id: string }>();
    if (existing.error) this.fail('bank lookup', existing.error);

    const { error } = existing.data
      ? await this.supabase.client
          .from('organizer_bank_accounts')
          .update(row)
          .eq('id', existing.data.id)
          .eq('organizer_id', organizerId)
      : await this.supabase.client
          .from('organizer_bank_accounts')
          .insert({ ...row, organizer_id: organizerId, is_primary: true });
    if (error) this.fail('bank', error);
    await this.audit(organizerId, actorId, 'verification.bank', {
      fields: ['bank_account'],
    });
    return {
      saved: true,
      accountLast4: row.account_last4,
      verificationStatus: 'unverified',
    };
  }

  async setCompany(organizerId: string, actorId: string, dto: SetCompanyDto) {
    await this.ensurePrivate(organizerId);
    const { error } = await this.supabase.client
      .from('organizer_private')
      .update({ business_type: dto.businessType })
      .eq('organizer_id', organizerId);
    if (error) this.fail('business type', error);
    await this.upsertDetails(
      organizerId,
      this.compact({
        registration_number: dto.registrationNumber,
        signatory_name: dto.signatoryName,
        signatory_designation: dto.signatoryDesignation,
      }),
    );
    await this.audit(organizerId, actorId, 'verification.company', {
      businessType: dto.businessType,
    });
    return { saved: true };
  }

  async setGst(organizerId: string, actorId: string, dto: SetGstDto) {
    await this.ensurePrivate(organizerId);
    const { error } = await this.supabase.client
      .from('organizer_private')
      .update({ gstin: dto.gstin, gst_legal_name: dto.gstLegalName })
      .eq('organizer_id', organizerId);
    if (error) this.fail('gst', error);
    await this.audit(organizerId, actorId, 'verification.gst', {
      fields: ['gstin', 'gst_legal_name'],
    });
    return { saved: true };
  }

  /** Owner only. Moves kyc_status to 'submitted' once the paid-tier sections are complete. */
  async submit(organizerId: string, actorId: string) {
    const member = await this.supabase.client
      .from('organizer_members')
      .select('role')
      .eq('organizer_id', organizerId)
      .eq('user_id', actorId)
      .eq('status', 'active')
      .maybeSingle<{ role: string }>();
    if (member.error) this.fail('membership', member.error);
    if (member.data?.role !== 'owner') {
      throw new ForbiddenException('Only the owner can submit verification');
    }

    const [priv, bank, details] = await this.load(organizerId);
    const status = priv?.kyc_status ?? 'not_started';
    if (status === 'verified') {
      throw new ConflictException('This organiser is already verified');
    }
    if (status === 'submitted') return { kycStatus: 'submitted' };

    const missing = missingForSubmit(this.readiness(priv, bank, details));
    if (missing.length > 0) {
      throw new UnprocessableEntityException({
        message: 'Complete these sections first',
        missing,
      });
    }
    const { error } = await this.supabase.client
      .from('organizer_private')
      .update({ kyc_status: 'submitted' })
      .eq('organizer_id', organizerId);
    if (error) this.fail('submit', error);
    await this.audit(organizerId, actorId, 'verification.submit', {
      kycStatus: 'submitted',
    });
    return { kycStatus: 'submitted' };
  }

  private async load(
    organizerId: string,
  ): Promise<[PrivateRow | null, BankRow | null, DetailRow | null]> {
    const client = this.supabase.client;
    const priv = await client
      .from('organizer_private')
      .select(PRIVATE_COLUMNS)
      .eq('organizer_id', organizerId)
      .maybeSingle();
    if (priv.error) this.fail('private', priv.error);
    const bank = await client
      .from('organizer_bank_accounts')
      .select(BANK_COLUMNS)
      .eq('organizer_id', organizerId)
      .eq('is_primary', true)
      .maybeSingle();
    if (bank.error) this.fail('bank', bank.error);
    const details = await client
      .from('organizer_details')
      .select(DETAIL_COLUMNS)
      .eq('organizer_id', organizerId)
      .maybeSingle();
    if (details.error) this.fail('details', details.error);
    return [priv.data ?? null, bank.data ?? null, details.data ?? null];
  }

  private readiness(
    priv: PrivateRow | null,
    bank: BankRow | null,
    details: DetailRow | null,
  ): ReadinessInput {
    return {
      legalName: priv?.legal_name?.trim() || null,
      panOnFile: Boolean(priv?.pan_last4),
      address: priv?.registered_address ?? null,
      hasBank: Boolean(bank),
      gstin: priv?.gstin ?? null,
      declaredOrgType: details?.declared_org_type ?? null,
      businessType: priv?.business_type ?? null,
      registrationNumber: details?.registration_number ?? null,
      signatoryName: details?.signatory_name ?? null,
      profileDone: Boolean(details?.declared_org_type),
    };
  }

  /** organizer_private may not exist yet for an organiser created without an application. */
  private async ensurePrivate(organizerId: string) {
    const { error } = await this.supabase.client
      .from('organizer_private')
      .upsert(
        { organizer_id: organizerId },
        { onConflict: 'organizer_id', ignoreDuplicates: true },
      );
    if (error) this.fail('private row', error);
  }

  private async upsertDetails(
    organizerId: string,
    patch: Record<string, unknown>,
  ) {
    const { error } = await this.supabase.client
      .from('organizer_details')
      .upsert(
        { organizer_id: organizerId, ...patch },
        { onConflict: 'organizer_id' },
      );
    if (error) this.fail('details', error);
  }

  private compact(values: Record<string, unknown>): Record<string, unknown> {
    return Object.fromEntries(
      Object.entries(values).filter(([, v]) => v !== undefined),
    );
  }

  private audit(
    organizerId: string,
    actorId: string,
    action: string,
    changes: Record<string, unknown>,
  ) {
    return writeAudit(this.supabase, {
      organizerId,
      actorUserId: actorId,
      action,
      entityType: 'organizer_private',
      entityId: organizerId,
      summary: action,
      changes: this.compact(changes),
    });
  }

  /** Logs the action and the database error code only, never its message: it could carry a value. */
  private fail(action: string, error: DbError): never {
    this.logger.error(`${action} -> ${error.code ?? 'error'}`);
    throw new InternalServerErrorException('Could not complete that request');
  }
}
