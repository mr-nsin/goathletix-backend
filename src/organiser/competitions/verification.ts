import type { SupabaseService } from '../../supabase.service';
import { isMissing } from '../growth/growth.shared';

/**
 * Does this event publish and certify only results the organiser has verified? Off without the column (SQL not
 * applied). Any other read problem is thrown: unverified winners must not be shown because a read failed.
 */
export async function verificationOn(
  client: SupabaseService['client'],
  eventId: string,
): Promise<boolean> {
  const { data, error } = await client
    .from('event_settings')
    .select('verify_winners')
    .eq('event_id', eventId)
    .maybeSingle<{ verify_winners?: boolean | null }>();
  if (error) {
    if (isMissing(error)) return false;
    throw new Error(`winner verification: ${error.message}`);
  }
  return data?.verify_winners === true;
}
