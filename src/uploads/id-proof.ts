import type { SupabaseService } from '../supabase.service';

/** The file name the public upload answers with. */
export const ID_PROOF_REF = /^[a-f0-9-]{36}\.(jpg|png|webp|pdf)$/;

/** Without the column (SQL not applied) or on a read problem, no event asks for an ID proof. */
export async function requiresIdProof(
  client: SupabaseService['client'],
  eventId: string,
): Promise<boolean> {
  const { data, error } = await client
    .from('event_settings')
    .select('require_id_proof')
    .eq('event_id', eventId)
    .maybeSingle<{ require_id_proof?: boolean }>();
  return !error && data?.require_id_proof === true;
}
