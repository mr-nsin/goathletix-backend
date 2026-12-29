import type { SupabaseService } from '../supabase.service';
import { istToday } from './registrations.logic';

/** "Changes allowed until": a plain date counts through that whole day in India, a timestamp to the instant. */
export function changesEnded(until: unknown, now: Date = new Date()): boolean {
  if (typeof until !== 'string' || !until) return false;
  if (until.length === 10) return until < istToday(now);
  // The form stores a chosen day as midnight; that day still counts.
  if (/T00:00:00(\.0+)?(Z|\+00:00)$/.test(until))
    return until.slice(0, 10) < istToday(now);
  return Date.parse(until) < now.getTime();
}

/** True when the organiser's last day for participant changes has passed. A read problem allows the change. */
export async function changesClosed(
  client: SupabaseService['client'],
  eventId: string,
): Promise<boolean> {
  const { data, error } = await client
    .from('events')
    .select('changes_allowed_until')
    .eq('id', eventId)
    .maybeSingle<{ changes_allowed_until?: string | null }>();
  return !error && changesEnded(data?.changes_allowed_until);
}
