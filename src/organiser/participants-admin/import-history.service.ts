import {
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { writeAudit } from '../verification/audit-log';

const PAGE = 1000;
const COMPLETENESS_FIELDS = ['email', 'phone', 'gender', 'birth_date'] as const;
const NEEDS_SQL = 'Upload history needs a database update first';

interface DbError {
  code?: string;
  message: string;
}
const missing = (e: DbError) =>
  ['PGRST205', 'PGRST204', '42P01', '42703'].includes(e.code ?? '');

export interface BatchRow {
  id: string;
  source: string;
  file_name: string | null;
  row_count: number;
  created_count: number;
  error_count: number;
  created_at: string;
  rolled_back_at: string | null;
  rolled_back_count: number | null;
}

const BATCH_COLUMNS =
  'id, source, file_name, row_count, created_count, error_count, created_at, rolled_back_at, rolled_back_count';

/** Upload history, undo of one upload, and how complete the participant records are. */
@Injectable()
export class ImportHistoryService {
  private readonly logger = new Logger(ImportHistoryService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async list(organizerId: string, eventId: string) {
    await this.assertEvent(organizerId, eventId);
    const { data, error } = await this.supabase.client
      .from('participant_import_batches')
      .select(BATCH_COLUMNS)
      .eq('organizer_id', organizerId)
      .eq('event_id', eventId)
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) {
      if (missing(error)) return { available: false, batches: [] };
      this.fail('list', error);
    }
    return {
      available: true,
      batches: (data ?? []) as unknown as BatchRow[],
    };
  }

  /**
   * Cancels the entries one upload created, which frees their places. Entries already checked in stay, and nothing is
   * deleted. Imported money was never taken here, so no refund is recorded.
   */
  async rollback(
    organizerId: string,
    eventId: string,
    batchId: string,
    userId: string,
  ) {
    await this.assertEvent(organizerId, eventId);
    const batch = await this.supabase.client
      .from('participant_import_batches')
      .select('id, rolled_back_at')
      .eq('id', batchId)
      .eq('organizer_id', organizerId)
      .eq('event_id', eventId)
      .maybeSingle<{ id: string; rolled_back_at: string | null }>();
    if (batch.error) {
      if (missing(batch.error))
        throw new ServiceUnavailableException(NEEDS_SQL);
      this.fail('batch', batch.error);
    }
    if (!batch.data) throw new NotFoundException('Upload not found');
    if (batch.data.rolled_back_at)
      throw new ConflictException('This upload was already undone');

    const tickets: { id: string; status: string }[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await this.supabase.client
        .from('tickets')
        .select('id, status')
        .eq('event_id', eventId)
        .eq('import_batch_id', batchId)
        .order('id', { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) this.fail('batch entries', error);
      const rows = (data ?? []) as { id: string; status: string }[];
      tickets.push(...rows);
      if (rows.length < PAGE) break;
    }

    let cancelled = 0;
    let kept = 0;
    let failed = 0;
    for (const t of tickets) {
      if (t.status === 'checked_in') kept += 1;
      if (t.status !== 'reserved' && t.status !== 'confirmed') continue;
      const rpc = await this.supabase.client.rpc('cancel_registration', {
        p_ticket: t.id,
        p_by: 'organizer',
        p_user: userId,
        p_reason: 'Upload undone',
        p_refund_inr: 0,
        p_refund_note: null,
        p_mark_refunded: false,
      });
      if (rpc.error) failed += 1;
      else cancelled += 1;
    }

    // Marked as undone only when nothing is left, so a failed entry can be tried again.
    if (!failed) {
      const { error } = await this.supabase.client
        .from('participant_import_batches')
        .update({
          rolled_back_at: new Date().toISOString(),
          rolled_back_by: userId,
          rolled_back_count: cancelled,
        })
        .eq('id', batchId)
        .eq('organizer_id', organizerId);
      if (error) this.fail('mark undone', error);
    }
    await writeAudit(this.supabase, {
      organizerId,
      eventId,
      actorUserId: userId,
      action: 'participant.import_rollback',
      entityType: 'event',
      entityId: eventId,
      summary: `Undid an upload: ${cancelled} entries cancelled`,
      changes: { cancelled, kept, failed },
    });
    return { cancelled, keptCheckedIn: kept, failed };
  }

  /** Share of the optional contact and profile fields that are filled, over entries that are not cancelled. */
  async completeness(organizerId: string, eventId: string) {
    await this.assertEvent(organizerId, eventId);
    const filled: Record<string, number> = {
      email: 0,
      phone: 0,
      gender: 0,
      birth_date: 0,
    };
    let total = 0;
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await this.supabase.client
        .from('tickets')
        .select('participants(email, phone, gender, birth_date)')
        .eq('event_id', eventId)
        .in('status', ['reserved', 'confirmed', 'checked_in'])
        .order('id', { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) this.fail('completeness', error);
      const rows = (data ?? []) as unknown as {
        participants: Record<string, string | null> | null;
      }[];
      for (const r of rows) {
        total += 1;
        for (const f of COMPLETENESS_FIELDS)
          if (r.participants?.[f]) filled[f] += 1;
      }
      if (rows.length < PAGE) break;
    }
    const sum = COMPLETENESS_FIELDS.reduce((n, f) => n + filled[f], 0);
    return {
      total,
      score: total
        ? Math.round((100 * sum) / (total * COMPLETENESS_FIELDS.length))
        : null,
      fields: COMPLETENESS_FIELDS.map((f) => ({
        field: f,
        filled: filled[f],
        missing: total - filled[f],
      })),
    };
  }

  private async assertEvent(organizerId: string, eventId: string) {
    const { data, error } = await this.supabase.client
      .from('events')
      .select('id')
      .eq('id', eventId)
      .eq('organizer_id', organizerId)
      .maybeSingle();
    if (error) this.fail('event lookup', error);
    if (!data) throw new NotFoundException('Event not found');
  }

  private fail(what: string, error: DbError): never {
    this.logger.error(`${what} -> ${error.code ?? ''} ${error.message}`);
    throw new InternalServerErrorException('Could not complete the request');
  }
}
