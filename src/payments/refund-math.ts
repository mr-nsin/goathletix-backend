import { isMissing } from '../organiser/growth/growth.shared';
import type { SupabaseService } from '../supabase.service';
import { entryPaid, type PaidLine } from './refund-rules';

/** What one ticket cost, read from its order. No ticket_addons table (not applied) means no add-ons. */
export async function paidForTicket(
  supabase: SupabaseService,
  orderId: string,
  ticketId: string,
): Promise<number> {
  const client = supabase.client;
  const [order, tickets, addons] = await Promise.all([
    client.from('orders').select('tax_inr').eq('id', orderId).maybeSingle(),
    client
      .from('tickets')
      .select('id, price_inr, discount_inr')
      .eq('order_id', orderId),
    client
      .from('ticket_addons')
      .select('ticket_id, amount_inr')
      .eq('order_id', orderId),
  ]);
  if (order.error) throw new Error(order.error.message);
  if (tickets.error) throw new Error(tickets.error.message);
  if (addons.error && !isMissing(addons.error))
    throw new Error(addons.error.message);
  const extra = (addons.data ?? []) as {
    ticket_id: string;
    amount_inr: number;
  }[];
  const lines: PaidLine[] = (
    (tickets.data ?? []) as {
      id: string;
      price_inr: number;
      discount_inr: number;
    }[]
  ).map((t) => ({
    ...t,
    addons_inr: extra
      .filter((a) => a.ticket_id === t.id)
      .reduce((n, a) => n + a.amount_inr, 0),
  }));
  return entryPaid(
    ticketId,
    lines,
    (order.data as { tax_inr?: number } | null)?.tax_inr ?? 0,
  );
}
