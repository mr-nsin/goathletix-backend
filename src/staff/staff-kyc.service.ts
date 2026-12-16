import {
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { writeAudit } from '../organiser/verification/audit-log';
import {
  sectionStatuses,
  type ReadinessInput,
} from '../organiser/verification/verification.logic';
import { SupabaseService } from '../supabase.service';
import type { KycQueueQueryDto, RevealPanDto } from './dto/staff.dto';

/** Never select pan, pan_secret_id, account numbers or the address body: staff lists show last four and flags only. */
const PRIVATE_COLUMNS =
  'organizer_id, legal_name, business_type, gstin, pan_last4, registered_address, kyc_status, kyc_verified_at, kyc_reviewed_by, kyc_notes';

interface PrivateRow {
  organizer_id: string;
  legal_name: string | null;
  business_type: string | null;
  gstin: string | null;
  pan_last4: string | null;
  registered_address: unknown;
  kyc_status: string;
  kyc_verified_at: string | null;
  kyc_reviewed_by: string | null;
  kyc_notes: string | null;
}

interface DetailRow {
  organizer_id: string;
  declared_org_type: string | null;
  registration_number: string | null;
  signatory_name: string | null;
}

@Injectable()
export class StaffKycService {
  private readonly logger = new Logger(StaffKycService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async queue(query: KycQueueQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const status = query.status ?? 'submitted';
    const from = (page - 1) * limit;

    const { data, count, error } = await this.supabase.client
      .from('organizer_private')
      .select(PRIVATE_COLUMNS, { count: 'exact' })
      .eq('kyc_status', status)
      .order('organizer_id', { ascending: true })
      .range(from, from + limit - 1);
    if (error) this.fail('queue', error);
    const rows = (data ?? []) as unknown as PrivateRow[];
    const ids = rows.map((r) => r.organizer_id);

    const names = new Map<string, string>();
    const details = new Map<string, DetailRow>();
    const banks = new Set<string>();
    const submittedAt = new Map<string, string>();
    if (ids.length > 0) {
      const client = this.supabase.client;
      const orgs = await client
        .from('organizers')
        .select('id, name')
        .in('id', ids);
      if (orgs.error) this.fail('organisers', orgs.error);
      for (const o of (orgs.data ?? []) as { id: string; name: string }[])
        names.set(o.id, o.name);

      const det = await client
        .from('organizer_details')
        .select(
          'organizer_id, declared_org_type, registration_number, signatory_name',
        )
        .in('organizer_id', ids);
      if (det.error) this.fail('details', det.error);
      for (const d of (det.data ?? []) as unknown as DetailRow[])
        details.set(d.organizer_id, d);

      const bank = await client
        .from('organizer_bank_accounts')
        .select('organizer_id')
        .in('organizer_id', ids)
        .eq('is_primary', true);
      if (bank.error) this.fail('bank', bank.error);
      for (const b of (bank.data ?? []) as { organizer_id: string }[])
        banks.add(b.organizer_id);

      const ev = await client
        .from('organizer_kyc_events')
        .select('organizer_id, created_at')
        .in('organizer_id', ids)
        .eq('to_status', 'submitted')
        .order('created_at', { ascending: true });
      if (ev.error) this.fail('events', ev.error);
      // Ascending, so the last write per organiser is the latest submission.
      for (const e of (ev.data ?? []) as {
        organizer_id: string;
        created_at: string;
      }[])
        submittedAt.set(e.organizer_id, e.created_at);
    }

    return {
      data: rows.map((r) => ({
        organizer_id: r.organizer_id,
        name: names.get(r.organizer_id) ?? null,
        kyc_status: r.kyc_status,
        submitted_at: submittedAt.get(r.organizer_id) ?? null,
        sections: sectionStatuses(
          this.readiness(
            r,
            details.get(r.organizer_id),
            banks.has(r.organizer_id),
          ),
        ),
      })),
      meta: {
        total: count ?? 0,
        page,
        limit,
        totalPages: Math.ceil((count ?? 0) / limit),
      },
    };
  }

  async review(organizerId: string) {
    const client = this.supabase.client;
    const priv = await this.loadPrivate(organizerId);
    const org = await client
      .from('organizers')
      .select('id, name')
      .eq('id', organizerId)
      .maybeSingle();
    if (org.error) this.fail('organiser', org.error);

    const det = await client
      .from('organizer_details')
      .select(
        'organizer_id, declared_org_type, registration_number, signatory_name',
      )
      .eq('organizer_id', organizerId)
      .maybeSingle();
    if (det.error) this.fail('details', det.error);
    const bank = await client
      .from('organizer_bank_accounts')
      .select('id')
      .eq('organizer_id', organizerId)
      .eq('is_primary', true)
      .maybeSingle();
    if (bank.error) this.fail('bank', bank.error);
    const docs = await client
      .from('organizer_kyc_documents')
      .select(
        'id, doc_type, status, review_note, reviewed_by, reviewed_at, uploaded_by, created_at',
      )
      .eq('organizer_id', organizerId)
      .order('created_at', { ascending: true });
    if (docs.error) this.fail('documents', docs.error);
    const events = await client
      .from('organizer_kyc_events')
      .select('id, from_status, to_status, actor, note, created_at')
      .eq('organizer_id', organizerId)
      .order('created_at', { ascending: false });
    if (events.error) this.fail('events', events.error);

    return {
      organizer_id: organizerId,
      name: (org.data as { name?: string } | null)?.name ?? null,
      kyc_status: priv.kyc_status,
      kyc_verified_at: priv.kyc_verified_at,
      kyc_reviewed_by: priv.kyc_reviewed_by,
      kyc_notes: priv.kyc_notes,
      legal_name: priv.legal_name,
      business_type: priv.business_type,
      pan_last4: priv.pan_last4,
      has_gstin: Boolean(priv.gstin),
      sections: sectionStatuses(
        this.readiness(priv, det.data ?? undefined, Boolean(bank.data)),
      ),
      documents: docs.data ?? [],
      timeline: events.data ?? [],
    };
  }

  approve(organizerId: string, actorId: string, note?: string) {
    return this.decide(organizerId, actorId, 'verified', note ?? null);
  }

  reject(organizerId: string, actorId: string, note: string) {
    return this.decide(organizerId, actorId, 'rejected', note);
  }

  /** Returns the PAN only to the caller; the RPC writes the audit row (reason and the fact of access, never the value). */
  async revealPan(organizerId: string, actorId: string, dto: RevealPanDto) {
    const rpc = await this.supabase.client.rpc('get_organizer_pan', {
      p_organizer: organizerId,
      p_actor: actorId,
      p_reason: dto.reason,
    });
    const error = rpc.error;
    if (error) {
      if (String(error.message ?? '').includes('ORGANIZER_NOT_FOUND'))
        throw new NotFoundException('Organiser not found');
      this.logger.error(`pan reveal -> ${error.code ?? 'error'}`);
      throw new InternalServerErrorException('Could not read PAN');
    }
    return {
      organizer_id: organizerId,
      reason: dto.reason,
      pan: (rpc.data as string | null) ?? null,
    };
  }

  private async decide(
    organizerId: string,
    actorId: string,
    to: 'verified' | 'rejected',
    note: string | null,
  ) {
    const priv = await this.loadPrivate(organizerId);
    if (priv.kyc_status !== 'submitted') {
      throw new ConflictException(
        `KYC is '${priv.kyc_status}', only 'submitted' can be reviewed`,
      );
    }
    // kyc_reviewed_by is accepted only from a staff/service-role session (guard_organizer_kyc_reviewer_trg).
    const { data, error } = await this.supabase.client
      .from('organizer_private')
      .update({
        kyc_status: to,
        kyc_reviewed_by: actorId,
        kyc_verified_at: to === 'verified' ? new Date().toISOString() : null,
        kyc_notes: note,
      })
      .eq('organizer_id', organizerId)
      .eq('kyc_status', 'submitted')
      .select('organizer_id');
    if (error) this.fail('decision', error);
    if (!data || data.length === 0) {
      throw new ConflictException('KYC was changed by someone else');
    }
    await writeAudit(this.supabase, {
      organizerId,
      actorUserId: actorId,
      action: to === 'verified' ? 'kyc.approve' : 'kyc.reject',
      entityType: 'organizer_private',
      entityId: organizerId,
      summary: `KYC ${to}`,
      changes: { from: 'submitted', to },
    });
    return { organizer_id: organizerId, kyc_status: to };
  }

  private async loadPrivate(organizerId: string): Promise<PrivateRow> {
    const { data, error } = await this.supabase.client
      .from('organizer_private')
      .select(PRIVATE_COLUMNS)
      .eq('organizer_id', organizerId)
      .maybeSingle();
    if (error) this.fail('private', error);
    if (!data) throw new NotFoundException('Organiser KYC not found');
    return data;
  }

  private readiness(
    priv: PrivateRow,
    d: DetailRow | undefined,
    hasBank: boolean,
  ): ReadinessInput {
    return {
      legalName: priv.legal_name?.trim() || null,
      panOnFile: Boolean(priv.pan_last4),
      address: priv.registered_address ?? null,
      hasBank,
      gstin: priv.gstin,
      declaredOrgType: d?.declared_org_type ?? null,
      businessType: priv.business_type,
      registrationNumber: d?.registration_number ?? null,
      signatoryName: d?.signatory_name ?? null,
      profileDone: Boolean(d?.declared_org_type),
    };
  }

  private fail(what: string, error: { code?: string }): never {
    this.logger.error(`${what} -> ${error.code ?? 'error'}`);
    throw new InternalServerErrorException(`Could not load ${what}`);
  }
}
