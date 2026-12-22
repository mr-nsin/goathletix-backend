import {
  ConflictException,
  ForbiddenException,
  ServiceUnavailableException,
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
import type {
  KycQueueQueryDto,
  PanRevealRequestDto,
  RequestMoreInfoDto,
  RevealPanDto,
} from './dto/staff.dto';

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

/** Approval stays valid for this long, and can be used once. */
export const PAN_APPROVAL_WINDOW_MS = 10 * 60 * 1000;
/** A request nobody approves is dropped after this long. */
export const PAN_REQUEST_TTL_MS = 24 * 60 * 60 * 1000;
const REQUEST_COLUMNS =
  'id, organizer_id, requested_by, reason, approved_by, approved_at, consumed_at, created_at';
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface RevealRequestRow {
  id: string;
  organizer_id: string;
  requested_by: string;
  reason: RevealPanDto['reason'];
  approved_by: string | null;
  approved_at: string | null;
  consumed_at: string | null;
  created_at: string;
}

/** PostgREST / Postgres codes for "this table is not there": the migration has not been applied yet. */
export function isMissingTable(error: { code?: string; message?: string }) {
  return (
    error.code === 'PGRST205' ||
    error.code === '42P01' ||
    (/kyc_pan_reveal_requests/.test(error.message ?? '') &&
      /(schema cache|does not exist)/.test(error.message ?? ''))
  );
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

  /**
   * Hand the review back to the organiser with a list of fields to fix and a short note.
   * Idempotent — only a 'submitted' KYC can enter 'needs_more_info'. Needs migration
   * 20261222000002 (CHECK constraint widened, kyc_requested_fields column added); the service
   * writes 'needs_more_info' into kyc_status either way and tolerates the column being absent.
   */
  async requestMoreInfo(
    organizerId: string,
    actorId: string,
    dto: RequestMoreInfoDto,
  ) {
    const priv = await this.loadPrivate(organizerId);
    if (priv.kyc_status !== 'submitted') {
      throw new ConflictException(
        `KYC is '${priv.kyc_status}', only 'submitted' can be asked for more info`,
      );
    }
    const fields = Array.from(
      new Set(dto.fields.map((f) => f.trim()).filter(Boolean)),
    );
    if (fields.length === 0) {
      throw new ConflictException('Name at least one field to redo');
    }
    const patch: Record<string, unknown> = {
      kyc_status: 'needs_more_info',
      kyc_reviewed_by: actorId,
      kyc_notes: dto.note,
      kyc_requested_fields: fields,
    };
    let { data, error } = await this.supabase.client
      .from('organizer_private')
      .update(patch)
      .eq('organizer_id', organizerId)
      .eq('kyc_status', 'submitted')
      .select('organizer_id');
    if (error && /kyc_requested_fields/.test(error.message ?? '')) {
      // The column is not deployed yet; keep the status change so review can continue.
      delete patch.kyc_requested_fields;
      const retry = await this.supabase.client
        .from('organizer_private')
        .update(patch)
        .eq('organizer_id', organizerId)
        .eq('kyc_status', 'submitted')
        .select('organizer_id');
      data = retry.data;
      error = retry.error;
    }
    if (error) this.fail('decision', error);
    if (!data || data.length === 0) {
      throw new ConflictException('KYC was changed by someone else');
    }
    await writeAudit(this.supabase, {
      organizerId,
      actorUserId: actorId,
      action: 'kyc.request_more_info',
      entityType: 'organizer_private',
      entityId: organizerId,
      summary: `KYC: more info asked (${fields.length} ${fields.length === 1 ? 'field' : 'fields'})`,
      changes: { from: 'submitted', to: 'needs_more_info', fields },
    });
    return {
      organizer_id: organizerId,
      kyc_status: 'needs_more_info' as const,
      fields,
    };
  }

  /**
   * Step 1 of dual control: a staff member asks to see a PAN and says why. Nothing is revealed.
   * Needs migration 20261219000001; until then this answers 503 and the single-staff reveal still works.
   */
  async requestPanReveal(
    organizerId: string,
    actorId: string,
    dto: PanRevealRequestDto,
  ) {
    await this.loadPrivate(organizerId);
    const { data, error } = await this.supabase.client
      .from('kyc_pan_reveal_requests')
      .insert({
        organizer_id: organizerId,
        requested_by: actorId,
        reason: dto.reason,
        note: dto.note,
      })
      .select('id')
      .single();
    if (error) {
      if (isMissingTable(error)) this.dualControlUnavailable();
      this.logger.error(`pan request -> ${error.code ?? 'error'}`);
      throw new InternalServerErrorException('Could not save the request');
    }
    const requestId = String((data as Record<string, unknown>).id);
    await writeAudit(this.supabase, {
      organizerId,
      actorUserId: actorId,
      action: 'kyc.pan_request',
      entityType: 'organizer_private',
      entityId: organizerId,
      summary: 'PAN reveal requested',
      changes: { request_id: requestId, reason: dto.reason },
    });
    return {
      request_id: requestId,
      organizer_id: organizerId,
      status: 'pending',
      next: 'Ask another staff member to approve this request.',
    };
  }

  /** Step 2: a DIFFERENT staff member approves. The requester may then reveal once within 10 minutes. */
  async approvePanReveal(requestId: string, actorId: string) {
    const row = await this.loadRequest(requestId);
    if (row.requested_by === actorId) {
      throw new ForbiddenException(
        'A different staff member must approve your request',
      );
    }
    if (row.approved_at) throw new ConflictException('Already approved');
    if (Date.now() - Date.parse(row.created_at) > PAN_REQUEST_TTL_MS) {
      throw new ConflictException('This request has expired. Make a new one.');
    }
    const { data, error } = await this.supabase.client
      .from('kyc_pan_reveal_requests')
      .update({
        approved_by: actorId,
        approved_at: new Date().toISOString(),
      })
      .eq('id', requestId)
      .is('approved_at', null)
      .select('id');
    if (error) {
      this.logger.error(`pan approve -> ${error.code ?? 'error'}`);
      throw new InternalServerErrorException('Could not save the approval');
    }
    if (!data || data.length === 0) {
      throw new ConflictException('Already approved');
    }
    await writeAudit(this.supabase, {
      organizerId: row.organizer_id,
      actorUserId: actorId,
      action: 'kyc.pan_approve',
      entityType: 'organizer_private',
      entityId: row.organizer_id,
      summary: 'PAN reveal approved',
      changes: { request_id: requestId, requested_by: row.requested_by },
    });
    return {
      request_id: requestId,
      status: 'approved',
      valid_for_minutes: PAN_APPROVAL_WINDOW_MS / 60000,
    };
  }

  /**
   * Returns the PAN only to the caller; the RPC writes the audit row (reason and the fact of access, never the value).
   * With dual control set up the caller must pass the id of a request that ANOTHER staff member approved
   * in the last 10 minutes; it works once. Without the table (migration not applied) the old single-staff
   * behaviour stays, with a warning in the log.
   */
  async revealPan(organizerId: string, actorId: string, dto: RevealPanDto) {
    const dual = await this.dualControlReady();
    let reason = dto.reason;
    let consumedId: string | null = null;
    let approver: string | null = null;
    if (dual) {
      if (!dto.requestId) {
        throw new ForbiddenException(
          'Revealing a PAN needs a second staff approver. Make a request, then ask another staff member to approve it.',
        );
      }
      const row = await this.loadRequest(dto.requestId);
      if (row.organizer_id !== organizerId || row.requested_by !== actorId) {
        throw new ForbiddenException('This approval is not yours to use');
      }
      if (!row.approved_at || !row.approved_by) {
        throw new ConflictException('This request has not been approved yet');
      }
      if (row.consumed_at) {
        throw new ConflictException('This approval was already used');
      }
      if (Date.now() - Date.parse(row.approved_at) > PAN_APPROVAL_WINDOW_MS) {
        throw new ConflictException(
          'The approval has expired. Make a new request.',
        );
      }
      const claim = await this.supabase.client
        .from('kyc_pan_reveal_requests')
        .update({ consumed_at: new Date().toISOString() })
        .eq('id', row.id)
        .is('consumed_at', null)
        .select('id');
      if (claim.error || !claim.data || claim.data.length === 0) {
        throw new ConflictException('This approval was already used');
      }
      consumedId = row.id;
      approver = row.approved_by;
      reason = row.reason;
    } else {
      this.logger.warn(
        'kyc_pan_reveal_requests is missing: PAN revealed with a single staff member. Apply supabase/pending/20261219000001_security_hardening.sql.',
      );
    }

    const rpc = await this.supabase.client.rpc('get_organizer_pan', {
      p_organizer: organizerId,
      p_actor: actorId,
      p_reason: reason,
    });
    const error = rpc.error;
    if (error) {
      if (consumedId) await this.releaseApproval(consumedId);
      if (String(error.message ?? '').includes('ORGANIZER_NOT_FOUND'))
        throw new NotFoundException('Organiser not found');
      this.logger.error(`pan reveal -> ${error.code ?? 'error'}`);
      throw new InternalServerErrorException('Could not read PAN');
    }
    if (consumedId) {
      await writeAudit(this.supabase, {
        organizerId,
        actorUserId: actorId,
        action: 'kyc.pan_reveal',
        entityType: 'organizer_private',
        entityId: organizerId,
        summary: 'PAN revealed with second approval',
        changes: { request_id: consumedId, approved_by: approver, reason },
      });
    }
    return {
      organizer_id: organizerId,
      reason,
      pan: (rpc.data as string | null) ?? null,
    };
  }

  /** True when the dual-control table exists. Any other failure also blocks (fail closed). */
  private async dualControlReady(): Promise<boolean> {
    const { error } = await this.supabase.client
      .from('kyc_pan_reveal_requests')
      .select('id')
      .limit(1);
    if (!error) return true;
    if (isMissingTable(error)) return false;
    this.logger.error(`pan dual control check -> ${error.code ?? 'error'}`);
    throw new InternalServerErrorException('Could not read PAN');
  }

  private async loadRequest(requestId: string): Promise<RevealRequestRow> {
    if (!UUID_RE.test(requestId))
      throw new NotFoundException('Request not found');
    const { data, error } = await this.supabase.client
      .from('kyc_pan_reveal_requests')
      .select(REQUEST_COLUMNS)
      .eq('id', requestId)
      .maybeSingle();
    if (error) {
      if (isMissingTable(error)) this.dualControlUnavailable();
      this.fail('request', error);
    }
    if (!data) throw new NotFoundException('Request not found');
    return data;
  }

  /** The PAN could not be read, so the approval is given back rather than burned. */
  private async releaseApproval(id: string) {
    await this.supabase.client
      .from('kyc_pan_reveal_requests')
      .update({ consumed_at: null })
      .eq('id', id);
  }

  private dualControlUnavailable(): never {
    this.logger.warn(
      'kyc_pan_reveal_requests is missing: apply supabase/pending/20261219000001_security_hardening.sql',
    );
    throw new ServiceUnavailableException(
      'Second-approver PAN reveal is not set up yet',
    );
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
