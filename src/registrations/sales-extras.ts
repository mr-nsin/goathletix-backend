import type { SupabaseService } from '../supabase.service';

type Client = SupabaseService['client'];

/**
 * The organiser's exact end of online sales; it replaces the event's registration close date when set. Without the
 * column (SQL not applied) or on a read problem there is none.
 */
export async function salesEndAt(
  client: Client,
  eventId: string,
): Promise<string | null> {
  const { data, error } = await client
    .from('event_settings')
    .select('sales_end_at')
    .eq('event_id', eventId)
    .maybeSingle<{ sales_end_at?: string | null }>();
  return (!error && data?.sales_end_at) || null;
}

/** What each bundle add-on contains, by fee item id. Empty without the column. */
export async function bundleContents(
  client: Client,
  eventId: string,
): Promise<Map<string, string[]>> {
  const { data, error } = await client
    .from('event_fee_items')
    .select('id, bundle_items')
    .eq('event_id', eventId)
    .eq('kind', 'addon');
  const out = new Map<string, string[]>();
  if (error || !Array.isArray(data)) return out;
  for (const r of data as { id: string; bundle_items?: string[] | null }[])
    if (r.bundle_items?.length) out.set(r.id, r.bundle_items);
  return out;
}

/** The name kept on the order line, so the record shows what a bundle held when it was bought. */
export const addonLineName = (name: string, contents?: string[]) =>
  contents?.length ? `${name} (${contents.join(', ')})`.slice(0, 200) : name;
