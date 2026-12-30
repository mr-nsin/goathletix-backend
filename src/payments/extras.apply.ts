import type { SupabaseService } from '../supabase.service';
import { isMissing } from '../organiser/growth/growth.shared';

/**
 * Delivers what a paid "extra" order bought (an add-on or a ticket type upgrade). Only one caller at a time holds the
 * claim, so the browser answer and the webhook cannot deliver twice. 'refund' means it can no longer be given and the
 * money must go back; 'busy' means another request is delivering it right now.
 */

type Client = SupabaseService['client'];

export interface ExtraRow {
  order_id: string;
  event_id: string;
  ticket_id: string;
  kind: 'addon' | 'upgrade';
  addons: { fee_item_id: string; name: string; amount_inr: number }[];
  from_category_id: string | null;
  to_category_id: string | null;
  label: string;
  status: 'awaiting' | 'applying' | 'applied' | 'refunded' | 'expired';
  claimed_at: string | null;
}

export type Delivery = 'paid' | 'refunded' | 'refund' | 'busy';

const STALE_CLAIM_MS = 60_000;
export const HOLDS_ENTRY = ['confirmed', 'checked_in'];

/** null when the order is an ordinary booking. Throws on a read problem: a booking must never be guessed. */
export async function findExtra(
  client: Client,
  orderId: string,
): Promise<ExtraRow | null> {
  const { data, error } = await client
    .from('order_extras')
    .select(
      'order_id, event_id, ticket_id, kind, addons, from_category_id, to_category_id, label, status, claimed_at',
    )
    .eq('order_id', orderId)
    .maybeSingle<ExtraRow>();
  if (error) {
    if (isMissing(error)) return null;
    throw new Error(`order extra: ${error.message}`);
  }
  return data ?? null;
}

export async function deliverExtra(
  client: Client,
  extra: ExtraRow,
  now = new Date(),
): Promise<Delivery> {
  if (extra.status === 'applied') return 'paid';
  if (extra.status === 'refunded') return 'refunded';
  // Replaced by a later purchase before the money arrived: it is returned.
  if (extra.status === 'expired') return 'refund';

  const first = extra.status === 'awaiting';
  let claim = client
    .from('order_extras')
    .update({ status: 'applying', claimed_at: now.toISOString() })
    .eq('order_id', extra.order_id)
    .eq('status', extra.status);
  if (!first) {
    const age = now.getTime() - Date.parse(extra.claimed_at ?? '');
    if (age < STALE_CLAIM_MS) return 'busy';
    claim = claim.eq('claimed_at', extra.claimed_at as string);
  }
  const claimed = await claim.select('order_id');
  if (claimed.error) throw new Error(`claim: ${claimed.error.message}`);
  if (!claimed.data?.length) return 'busy';

  const ticket = await client
    .from('tickets')
    .select('id, status, category_id')
    .eq('id', extra.ticket_id)
    .maybeSingle<{ id: string; status: string; category_id: string }>();
  if (ticket.error) throw new Error(`entry: ${ticket.error.message}`);
  if (!ticket.data || !HOLDS_ENTRY.includes(ticket.data.status))
    return 'refund';

  if (extra.kind === 'upgrade') {
    const at = ticket.data.category_id;
    if (at === extra.to_category_id) {
      // Already there before anyone here tried: the organiser moved it, so nothing was bought.
      if (first) return 'refund';
    } else {
      if (at !== extra.from_category_id) return 'refund';
      const moved = await client
        .from('tickets')
        .update({ category_id: extra.to_category_id, wave_id: null })
        .eq('id', extra.ticket_id)
        .eq('category_id', extra.from_category_id)
        .in('status', HOLDS_ENTRY)
        .select('id');
      // The capacity trigger (0022) refuses the move when the ticket type filled up meanwhile.
      if (moved.error?.code === '23514') return 'refund';
      if (moved.error) throw new Error(`upgrade: ${moved.error.message}`);
      if (!moved.data?.length) return 'refund';
    }
  } else {
    const have = await client
      .from('ticket_addons')
      .select('order_id, fee_item_id')
      .eq('ticket_id', extra.ticket_id);
    if (have.error) throw new Error(`add-ons: ${have.error.message}`);
    const rows = (have.data ?? []) as {
      order_id: string;
      fee_item_id: string | null;
    }[];
    if (!rows.some((r) => r.order_id === extra.order_id)) {
      if (
        extra.addons.some((a) =>
          rows.some((r) => r.fee_item_id === a.fee_item_id),
        )
      )
        return 'refund';
      const added = await client.from('ticket_addons').insert(
        extra.addons.map((a) => ({
          order_id: extra.order_id,
          ticket_id: extra.ticket_id,
          fee_item_id: a.fee_item_id,
          name_snapshot: a.name,
          amount_inr: a.amount_inr,
        })),
      );
      // The add-on was removed from the event while the buyer was paying.
      if (added.error?.code === '23503') return 'refund';
      if (added.error && added.error.code !== '23505')
        throw new Error(`add-ons: ${added.error.message}`);
    }
  }

  const paid = await client
    .from('orders')
    .update({
      status: 'paid',
      paid_at: now.toISOString(),
      cancelled_at: null,
    })
    .eq('id', extra.order_id)
    .eq('status', 'cancelled');
  if (paid.error) throw new Error(`order: ${paid.error.message}`);
  const done = await client
    .from('order_extras')
    .update({ status: 'applied', applied_at: now.toISOString() })
    .eq('order_id', extra.order_id);
  if (done.error) throw new Error(`mark applied: ${done.error.message}`);
  return 'paid';
}
