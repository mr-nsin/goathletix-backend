import { Logger } from '@nestjs/common';
import { markAudited } from '../../common/audit/audit-context';
import type { SupabaseService } from '../../supabase.service';

const logger = new Logger('OrganiserAuditLog');

export interface AuditEntry {
  organizerId: string;
  eventId?: string | null;
  /** null: the system did it on a schedule, nobody signed in. */
  actorUserId: string | null;
  /** `entity.verb`, lower case, matches the 0039 CHECK. */
  action: string;
  entityType: string;
  entityId?: string | null;
  summary?: string;
  /** Field names or small before/after values. NEVER a PAN, account number or other secret. */
  changes?: Record<string, unknown>;
}

/**
 * Appends a row to organizer_audit_log (0039). Best effort: an audit failure is logged by code only
 * and never blocks or fails the action that was already done.
 */
export async function writeAudit(
  supabase: SupabaseService,
  entry: AuditEntry,
): Promise<void> {
  markAudited();
  try {
    const { error } = await supabase.client.from('organizer_audit_log').insert({
      organizer_id: entry.organizerId,
      event_id: entry.eventId ?? null,
      actor_user_id: entry.actorUserId,
      actor_kind: entry.actorUserId ? 'user' : 'system',
      action: entry.action,
      entity_type: entry.entityType,
      entity_id: entry.entityId ?? null,
      summary: entry.summary?.slice(0, 300),
      changes: entry.changes ?? {},
    });
    if (error)
      logger.error(`audit ${entry.action} -> ${error.code ?? 'error'}`);
  } catch {
    logger.error(`audit ${entry.action} -> threw`);
  }
}
