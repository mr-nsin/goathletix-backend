import type { Logger } from '@nestjs/common';
import { markAudited } from '../../common/audit/audit-context';
import type { SupabaseService } from '../../supabase.service';

export interface AuditEntry {
  organizerId: string;
  eventId?: string | null;
  actorUserId: string;
  /** `entity.verb`, lower case with underscores (the table has a CHECK on the shape). */
  action: string;
  entityType: string;
  entityId?: string | null;
  summary?: string;
  /** Field names or counts only. Never a body text, address, token or secret. */
  changes?: Record<string, unknown>;
}

/**
 * Appends one organizer_audit_log row (migration 0039, service role insert). Best effort: the action
 * already happened, so a failed audit write is logged and never turns the response into an error.
 */
export async function writeAudit(
  supabase: SupabaseService,
  logger: Logger,
  entry: AuditEntry,
): Promise<void> {
  markAudited();
  try {
    const { error } = await supabase.client.from('organizer_audit_log').insert({
      organizer_id: entry.organizerId,
      event_id: entry.eventId ?? null,
      actor_user_id: entry.actorUserId,
      actor_kind: 'user',
      action: entry.action,
      entity_type: entry.entityType,
      entity_id: entry.entityId ?? null,
      summary: entry.summary?.slice(0, 300) ?? null,
      changes: entry.changes ?? {},
    });
    if (error) logger.error(`audit ${entry.action} -> ${error.message}`);
  } catch (err) {
    logger.error(`audit ${entry.action} -> ${String(err)}`);
  }
}

/** Types a Supabase row. The client is untyped here, so rows arrive as any; this states the shape once, in one place. */
export function cast<T>(value: unknown): T {
  return value as T;
}
