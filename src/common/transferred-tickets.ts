import type { Logger } from '@nestjs/common';
import { isMissingColumn } from '../organiser/growth/growth.shared';
import type { SupabaseService } from '../supabase.service';

/**
 * Which of these entries an organiser transferred: the transfer time on the ticket, or the change log (the column
 * may be missing, and older transfers were saved without it). If neither can be read, all count as transferred.
 */
export async function transferredTickets(
  supabase: SupabaseService,
  logger: Logger,
  ticketIds: string[],
): Promise<Set<string>> {
  const out = new Set<string>();
  if (!ticketIds.length) return out;
  const [stamped, logged] = await Promise.all([
    supabase.client
      .from('tickets')
      .select('id, transferred_at')
      .in('id', ticketIds),
    supabase.client
      .from('organizer_audit_log')
      .select('entity_id')
      .eq('action', 'registration.transfer')
      .in('entity_id', ticketIds),
  ]);
  if ((stamped.error && !isMissingColumn(stamped.error)) || logged.error) {
    logger.warn('could not check for transferred entries');
    return new Set(ticketIds);
  }
  for (const t of (stamped.data ?? []) as {
    id: string;
    transferred_at?: string | null;
  }[])
    if (t.transferred_at) out.add(t.id);
  for (const l of (logged.data ?? []) as { entity_id: string }[])
    out.add(l.entity_id);
  return out;
}
