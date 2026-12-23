import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { assertEvent, failWith, isMissing } from '../growth/growth.shared';
import { writeAudit } from '../verification/audit-log';
import {
  ListResultsQueryDto,
  ResultRowDto,
  UpdateResultDto,
  UploadResultsDto,
} from './competitions.dto';
import { normaliseResultRow } from './competitions.logic';

const RESULT_COLUMNS =
  'id, event_id, ticket_id, bib, attendee_name, category, division_id, finish_time_ms, status, rank, uploaded_at';

interface TicketLookup {
  id: string;
  attendee_name: string | null;
  bib_number: string | null;
}

/**
 * Uploaded results per event. CSV payload comes through as a JSON rows array. Rows are matched to a
 * confirmed/checked-in ticket by bib first, then attendee name; unmatched rows still save with a null
 * ticket id so an organiser can correct them later.
 */
@Injectable()
export class ResultsService {
  private readonly logger = new Logger(ResultsService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async list(organizerId: string, eventId: string, query: ListResultsQueryDto) {
    await assertEvent(this.supabase, this.logger, organizerId, eventId);
    let q = this.supabase.client
      .from('events_results')
      .select(RESULT_COLUMNS)
      .eq('event_id', eventId);
    if (query.category) q = q.eq('category', query.category);
    if (query.divisionId) q = q.eq('division_id', query.divisionId);
    const { data, error } = await q
      .order('rank', { ascending: true, nullsFirst: false })
      .order('finish_time_ms', { ascending: true, nullsFirst: false });
    if (error) {
      if (isMissing(error)) return { data: [], setup_needed: true };
      failWith(this.logger, 'load results', error);
    }
    return { data: data ?? [], setup_needed: false };
  }

  async upload(
    organizerId: string,
    userId: string,
    eventId: string,
    dto: UploadResultsDto,
  ) {
    await assertEvent(this.supabase, this.logger, organizerId, eventId);
    const prepared = dto.rows
      .map((r: ResultRowDto) =>
        normaliseResultRow({
          bib: r.bib,
          attendeeName: r.attendeeName,
          category: r.category,
          divisionId: r.divisionId,
          finishTimeMs: r.finishTimeMs,
          status: r.status,
        }),
      )
      .filter((r): r is NonNullable<typeof r> => r !== null);

    const tickets = await this.loadTickets(eventId);
    const byBib = new Map<string, TicketLookup>();
    const byName = new Map<string, TicketLookup>();
    for (const t of tickets) {
      if (t.bib_number) byBib.set(t.bib_number, t);
      if (t.attendee_name) byName.set(t.attendee_name.trim().toLowerCase(), t);
    }

    const rows = prepared.map((r) => {
      const match =
        (r.bib && byBib.get(r.bib)) ||
        byName.get(r.attendeeName.trim().toLowerCase()) ||
        null;
      return {
        event_id: eventId,
        ticket_id: match?.id ?? null,
        bib: r.bib,
        attendee_name: r.attendeeName,
        category: r.category,
        division_id: r.divisionId,
        finish_time_ms: r.finishTimeMs,
        status: r.status,
      };
    });
    if (rows.length === 0) return { data: [], matched: 0 };
    const { data, error } = await this.supabase.client
      .from('events_results')
      .insert(rows)
      .select(RESULT_COLUMNS);
    if (error) failWith(this.logger, 'upload results', error);
    const inserted = (data ?? []) as Array<{
      id: string;
      ticket_id: string | null;
    }>;
    const matched = inserted.filter((r) => r.ticket_id).length;
    await writeAudit(this.supabase, {
      organizerId,
      eventId,
      actorUserId: userId,
      action: 'results.upload',
      entityType: 'event',
      entityId: eventId,
      summary: `Uploaded ${inserted.length} result rows (${matched} matched)`,
    });
    return { data: inserted, matched };
  }

  async update(
    organizerId: string,
    userId: string,
    eventId: string,
    resultId: string,
    dto: UpdateResultDto,
  ) {
    await assertEvent(this.supabase, this.logger, organizerId, eventId);
    const patch: Record<string, string | number | null> = {};
    if (dto.bib !== undefined) patch.bib = dto.bib?.trim() || null;
    if (dto.attendeeName !== undefined)
      patch.attendee_name = dto.attendeeName.trim();
    if (dto.category !== undefined)
      patch.category = dto.category?.trim() || null;
    if (dto.finishTimeMs !== undefined) patch.finish_time_ms = dto.finishTimeMs;
    if (dto.status !== undefined) patch.status = dto.status;
    const fields = Object.keys(patch);
    if (fields.length === 0) throw new BadRequestException('Nothing to change');

    // A corrected bib or name is matched to a ticket again, the same way an upload is.
    if ('bib' in patch || 'attendee_name' in patch) {
      const { data: current, error: readError } = await this.supabase.client
        .from('events_results')
        .select('bib, attendee_name')
        .eq('id', resultId)
        .eq('event_id', eventId)
        .maybeSingle<{ bib: string | null; attendee_name: string }>();
      if (readError) failWith(this.logger, 'load the result', readError);
      if (!current) throw new NotFoundException('Result not found');
      const bib = 'bib' in patch ? patch.bib : current.bib;
      const name = String(patch.attendee_name ?? current.attendee_name)
        .trim()
        .toLowerCase();
      const tickets = await this.loadTickets(eventId);
      const match =
        (bib && tickets.find((t) => t.bib_number === bib)) ||
        tickets.find((t) => t.attendee_name?.trim().toLowerCase() === name);
      patch.ticket_id = match ? match.id : null;
    }

    const { data, error } = await this.supabase.client
      .from('events_results')
      .update(patch)
      .eq('id', resultId)
      .eq('event_id', eventId)
      .select(RESULT_COLUMNS);
    if (error) {
      if (error.code === '23505')
        throw new ConflictException('Another result already has that bib');
      failWith(this.logger, 'save the result', error);
    }
    const saved = (data ?? []) as unknown[];
    if (saved.length === 0) throw new NotFoundException('Result not found');
    await writeAudit(this.supabase, {
      organizerId,
      eventId,
      actorUserId: userId,
      action: 'results.update',
      entityType: 'result',
      entityId: resultId,
      summary: 'Edited one result row',
      changes: { fields },
    });
    return saved[0];
  }

  async remove(
    organizerId: string,
    userId: string,
    eventId: string,
    resultId: string,
  ) {
    await assertEvent(this.supabase, this.logger, organizerId, eventId);
    const { data, error } = await this.supabase.client
      .from('events_results')
      .delete()
      .eq('id', resultId)
      .eq('event_id', eventId)
      .select('id');
    if (error) failWith(this.logger, 'delete the result', error);
    if (((data ?? []) as unknown[]).length === 0)
      throw new NotFoundException('Result not found');
    await writeAudit(this.supabase, {
      organizerId,
      eventId,
      actorUserId: userId,
      action: 'results.delete',
      entityType: 'result',
      entityId: resultId,
    });
    return { id: resultId, deleted: true };
  }

  /** Public view: results of a published event, grouped by category. */
  async listPublic(eventId: string, category?: string) {
    let q = this.supabase.client
      .from('events_results')
      .select(
        'bib, attendee_name, category, finish_time_ms, status, rank, uploaded_at',
      )
      .eq('event_id', eventId);
    if (category) q = q.eq('category', category);
    const { data, error } = await q
      .order('category', { ascending: true, nullsFirst: true })
      .order('rank', { ascending: true, nullsFirst: false })
      .order('finish_time_ms', { ascending: true, nullsFirst: false });
    if (error) {
      if (isMissing(error)) return [];
      failWith(this.logger, 'load public results', error);
    }
    return data ?? [];
  }

  private async loadTickets(eventId: string): Promise<TicketLookup[]> {
    const { data, error } = await this.supabase.client
      .from('tickets')
      .select('id, attendee_name, bib_number')
      .eq('event_id', eventId)
      .in('status', ['confirmed', 'checked_in']);
    if (error) {
      if (isMissing(error)) return [];
      failWith(this.logger, 'load tickets', error);
    }
    return data ?? [];
  }
}
