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

/** Things a participant can otherwise change that the organiser may lock one by one. */
export const LOCKABLE_FIELDS = [
  'name',
  'ticket_type',
  'division',
  'team',
  'details',
  'photo',
  'team_members',
] as const;
export type LockableField = (typeof LOCKABLE_FIELDS)[number];

export const FIELD_LOCKED = 'The organiser has locked this detail';

/** The fields locked for an event. Without the column (SQL not applied) or on a read problem, none are. */
export async function lockedFields(
  client: SupabaseService['client'],
  eventId: string,
): Promise<string[]> {
  const { data, error } = await client
    .from('event_settings')
    .select('locked_fields')
    .eq('event_id', eventId)
    .maybeSingle<{ locked_fields?: string[] | null }>();
  return !error && Array.isArray(data?.locked_fields) ? data.locked_fields : [];
}
