import {
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { isMissingColumn } from '../event-page/event-page.logic';
import { writeAudit } from '../verification/audit-log';
import { binDaysLeft } from './workspace.logic';

interface DbError {
  code?: string;
  message: string;
}

interface BinRow {
  id: string;
  event_name: string;
  city: string | null;
  start_date?: string | null;
  event_date?: string | null;
  deleted_at?: string | null;
  updated_at?: string | null;
}

/**
 * The recycle bin. Deleting a draft (OrganiserEventLifecycleService.remove) already archives it: the row is kept with
 * publication_status = 'archived', and the organiser's lists and the public pages leave archived events out. This service lists
 * those, restores one back to a draft, or erases one that was never published and has no tickets. A published event, or one with
 * any ticket, is never erased from here.
 */
@Injectable()
export class RecycleBinService {
  private readonly logger = new Logger(RecycleBinService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async list(organizerId: string) {
    const rows = await this.binned(organizerId);
    const ids = rows.map((r) => r.id);
    const withTickets = await this.idsWithTickets(ids);
    const now = Date.now();
    const data = rows.map((r) => {
      const deletedAt = r.deleted_at ?? null;
      const daysLeft = binDaysLeft(deletedAt, now);
      return {
        id: r.id,
        name: r.event_name,
        city: r.city,
        date: (r.start_date ?? r.event_date ?? '').slice(0, 10) || null,
        deleted_at: deletedAt,
        days_left: daysLeft,
        can_restore: daysLeft === null || daysLeft > 0,
        has_tickets: withTickets.has(r.id),
      };
    });
    return { data, meta: { total: data.length, window_days: 30 } };
  }

  async restore(organizerId: string, userId: string, eventId: string) {
    const row = await this.requireBinned(organizerId, eventId);
    const daysLeft = binDaysLeft(row.deleted_at);
    if (daysLeft !== null && daysLeft <= 0) {
      throw new ConflictException(
        'This event was deleted more than 30 days ago and can no longer be restored',
      );
    }
    await this.write(organizerId, eventId, {
      publication_status: 'draft',
      deleted_at: null,
    });
    await writeAudit(this.supabase, {
      organizerId,
      eventId,
      actorUserId: userId,
      action: 'event.restore',
      entityType: 'event',
      entityId: eventId,
      summary: `Restored "${row.event_name}" from the recycle bin as a draft`,
    });
    return { id: eventId, restored: true, publication_status: 'draft' };
  }

  /** Erases the row. Only an archived event that was never published and has no tickets of any kind. */
  async purge(organizerId: string, userId: string, eventId: string) {
    const row = await this.requireBinned(organizerId, eventId);
    if ((await this.idsWithTickets([eventId])).has(eventId)) {
      throw new ConflictException(
        'This event has tickets, so it cannot be erased. It stays in the bin.',
      );
    }
    if (await this.wasPublished(organizerId, eventId)) {
      throw new ConflictException(
        'This event was published at some point, so it cannot be erased',
      );
    }
    const { data, error } = await this.supabase.client
      .from('events')
      .delete()
      .eq('id', eventId)
      .eq('organizer_id', organizerId)
      .eq('publication_status', 'archived')
      .select('id');
    if (error) {
      // 23503: something still points at the event (for example a log row). Keep it rather than lose history.
      if (error.code === '23503') {
        throw new ConflictException(
          'Other records still refer to this event, so it cannot be erased',
        );
      }
      this.fail('purge', error);
    }
    if (((data ?? []) as unknown[]).length === 0)
      throw new NotFoundException('Event not found in the recycle bin');
    await writeAudit(this.supabase, {
      organizerId,
      eventId: null,
      actorUserId: userId,
      action: 'event.purge',
      entityType: 'event',
      entityId: eventId,
      summary: `Erased the deleted draft "${row.event_name}"`,
    });
    return { id: eventId, erased: true };
  }

  /** Archived events of the organiser. start_date and deleted_at are tried first and dropped when the database lacks them. */
  private async binned(organizerId: string): Promise<BinRow[]> {
    const tries = [
      'id, event_name, city, start_date, deleted_at, updated_at',
      'id, event_name, city, start_date, updated_at',
      'id, event_name, city, event_date',
    ];
    let last: DbError | null = null;
    for (const select of tries) {
      const { data, error } = await this.supabase.client
        .from('events')
        .select(select)
        .eq('organizer_id', organizerId)
        .eq('publication_status', 'archived')
        .order('event_name', { ascending: true })
        .limit(200);
      if (!error) return (data ?? []) as unknown as BinRow[];
      if (!isMissingColumn(error)) this.fail('list', error);
      last = error;
    }
    return this.fail('list', last ?? { message: 'unknown' });
  }

  private async requireBinned(organizerId: string, eventId: string) {
    const rows = (await this.binned(organizerId)).filter(
      (r) => r.id === eventId,
    );
    if (rows.length === 0)
      throw new NotFoundException('Event not found in the recycle bin');
    return rows[0];
  }

  private async idsWithTickets(ids: string[]): Promise<Set<string>> {
    if (ids.length === 0) return new Set();
    const { data, error } = await this.supabase.client
      .from('tickets')
      .select('event_id')
      .in('event_id', ids)
      .limit(5000);
    if (error) this.fail('tickets', error);
    return new Set(
      ((data ?? []) as unknown as Array<{ event_id: string }>).map(
        (r) => r.event_id,
      ),
    );
  }

  /** The audit log records every publish and unpublish. When it cannot be read, the answer is "yes" so nothing is erased by mistake. */
  private async wasPublished(organizerId: string, eventId: string) {
    const { count, error } = await this.supabase.client
      .from('organizer_audit_log')
      .select('id', { count: 'exact', head: true })
      .eq('organizer_id', organizerId)
      .eq('event_id', eventId)
      .in('action', ['event.publish', 'event.unpublish']);
    if (error) {
      this.logger.warn(
        `publish history unreadable -> ${error.code ?? 'error'}`,
      );
      return true;
    }
    return (count ?? 0) > 0;
  }

  /** Update scoped to the organiser; drops deleted_at when that column is not applied yet. */
  private async write(
    organizerId: string,
    eventId: string,
    patch: Record<string, unknown>,
  ) {
    const run = (row: Record<string, unknown>) =>
      this.supabase.client
        .from('events')
        .update(row)
        .eq('id', eventId)
        .eq('organizer_id', organizerId)
        .eq('publication_status', 'archived');
    let { error } = await run(patch);
    if (error && isMissingColumn(error)) {
      const rest = { ...patch };
      delete rest.deleted_at;
      ({ error } = await run(rest));
    }
    if (error) this.fail('restore', error);
  }

  private fail(action: string, error: DbError): never {
    this.logger.error(`recycle bin ${action} -> ${error.message}`);
    throw new InternalServerErrorException('Could not complete that request');
  }
}
