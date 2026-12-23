import { Logger } from '@nestjs/common';
import { markAudited } from '../common/audit/audit-context';
import type { SupabaseService } from '../supabase.service';

const logger = new Logger('SellerAuditLog');
let warnedMissing = false;

export interface SellerAuditEntry {
  sellerId: string;
  actorUserId: string;
  /** `entity.verb`, lower case. */
  action: string;
  entityType: string;
  entityId?: string | null;
  summary?: string;
  /** Field names or small before/after values. Never a PAN, GSTIN or bank detail. */
  changes?: Record<string, unknown>;
}

/**
 * Appends a row to seller_audit_log (pending SQL 20261225000001). Best effort: a failure is logged by
 * code only and never blocks the action that already happened. Until the table exists nothing is stored
 * and one warning is logged.
 */
export async function writeSellerAudit(
  supabase: SupabaseService,
  entry: SellerAuditEntry,
): Promise<void> {
  markAudited();
  try {
    const { error } = await supabase.client.from('seller_audit_log').insert({
      seller_id: entry.sellerId,
      actor_user_id: entry.actorUserId,
      action: entry.action,
      entity_type: entry.entityType,
      entity_id: entry.entityId ?? null,
      summary: entry.summary?.slice(0, 300),
      changes: entry.changes ?? {},
    });
    if (error) {
      if (/42P01|PGRST205/.test(error.code ?? '')) {
        if (!warnedMissing) {
          warnedMissing = true;
          logger.warn(
            'seller_audit_log is missing: apply supabase/pending/20261225000001_seller_dashboard.sql; seller changes are not recorded until then',
          );
        }
      } else {
        logger.error(`audit ${entry.action} -> ${error.code ?? 'error'}`);
      }
    }
  } catch {
    logger.error(`audit ${entry.action} -> threw`);
  }
}
