import type { Logger } from '@nestjs/common';
import { pageAll, typed } from '../organiser/growth/growth.shared';
import type { SupabaseService } from '../supabase.service';

/**
 * Email addresses this organiser may not mail: their own opt-outs and platform-wide ones. Addresses are never put
 * into a query filter (a quote in one breaks the whole request); the caller compares in code. A list that cannot be
 * read in full throws, so nothing is sent.
 */
export async function emailOptOuts(
  supabase: SupabaseService,
  logger: Logger,
  organizerId: string,
): Promise<Set<string>> {
  const { rows, truncated } = await pageAll<unknown>(
    logger,
    'load the unsubscribes',
    (from, to) =>
      supabase.client
        .from('message_opt_outs')
        .select('recipient_norm')
        .eq('channel', 'email')
        .or(`organizer_id.is.null,organizer_id.eq.${organizerId}`)
        .order('id')
        .range(from, to),
  );
  if (truncated) throw new Error('too many unsubscribes to read');
  return new Set(
    typed<{ recipient_norm: string }[]>(rows).map((r) => r.recipient_norm),
  );
}
