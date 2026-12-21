import type { Logger } from '@nestjs/common';
import type { SupabaseService } from '../supabase.service';
import { assignSchemeBibs } from './bib-scheme';

/**
 * What happens to a booking after it is written: confirming it (free orders at once, paid ones when an organiser marks them paid)
 * and giving seats back when a paid order is abandoned. Each step prefers one atomic database function from
 * supabase/pending/20261218000001_registration_lifecycle.sql and, until that is applied, does the same with plain
 * updates that are safe to repeat. A missing function is logged once, not on every request.
 */

type Client = SupabaseService['client'];
type DbError = { code?: string; message?: string } | null;

/** How long a seat of an unpaid (paid-tier) order is held. Override with REGISTRATION_HOLD_MINUTES. */
export const DEFAULT_HOLD_MINUTES = 15;
export function holdMinutes(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.REGISTRATION_HOLD_MINUTES);
  return Number.isFinite(n) && n >= 1 && n <= 24 * 60
    ? Math.floor(n)
    : DEFAULT_HOLD_MINUTES;
}

export const OPEN_TICKET = ['reserved', 'confirmed', 'checked_in'];

export function isMissingFunction(error: DbError): boolean {
  if (!error) return false;
  return (
    error.code === 'PGRST202' ||
    error.code === '42883' ||
    /could not find the function|function .* does not exist/i.test(
      error.message ?? '',
    )
  );
}

const warned = new Set<string>();
function warnOnce(logger: Logger, key: string, text: string) {
  if (warned.has(key)) return;
  warned.add(key);
  logger.warn(text);
}
/** For tests: forget which warnings were already logged. */
export function resetLifecycleWarnings() {
  warned.clear();
}

/**
 * Marks a booking's reserved tickets confirmed (one ticket when `ticketId` is given, else all of the order) and the order paid once
 * none is left reserved. Safe to repeat. Returns how many tickets it confirmed.
 */
export async function confirmOrder(
  client: Client,
  logger: Logger,
  orderId: string,
  ticketId?: string,
): Promise<number> {
  const confirmed = await confirmTickets(client, logger, orderId, ticketId);
  if (confirmed > 0) await numberConfirmed(client, logger, orderId);
  return confirmed;
}

/**
 * Gives the booking's newly confirmed entries their participant numbers when the organiser switched a number scheme on.
 * Best effort: a failure is logged and never undoes the confirmation (the organiser can assign numbers from Participants).
 */
async function numberConfirmed(
  client: Client,
  logger: Logger,
  orderId: string,
) {
  try {
    const { data, error } = await client
      .from('orders')
      .select('event_context_id')
      .eq('id', orderId)
      .maybeSingle();
    const eventId = (data as { event_context_id?: string } | null)
      ?.event_context_id;
    if (error || !eventId) return;
    await assignSchemeBibs(client, logger, eventId, orderId);
  } catch (err) {
    logger.error(`numbering order ${orderId} failed: ${String(err)}`);
  }
}

async function confirmTickets(
  client: Client,
  logger: Logger,
  orderId: string,
  ticketId?: string,
): Promise<number> {
  const rpc = await client.rpc('confirm_order_tickets', {
    p_order: orderId,
    p_ticket: ticketId ?? null,
  });
  if (!rpc.error) return Number(rpc.data ?? 0);
  if (!isMissingFunction(rpc.error))
    throw new Error(`confirm_order_tickets: ${rpc.error.message}`);
  warnOnce(
    logger,
    'confirm_order_tickets',
    'confirm_order_tickets is not applied (supabase/pending/20261218000001): confirming with plain updates',
  );

  const now = new Date().toISOString();
  // A confirmed ticket must carry waiver_accepted_at (tickets_confirmed_needs_waiver, 0023).
  let stamp = client
    .from('tickets')
    .update({ waiver_accepted_at: now })
    .eq('order_id', orderId)
    .eq('status', 'reserved')
    .is('waiver_accepted_at', null);
  if (ticketId) stamp = stamp.eq('id', ticketId);
  const stamped = await stamp;
  if (stamped.error) throw new Error(`stamp: ${stamped.error.message}`);

  let conf = client
    .from('tickets')
    .update({ status: 'confirmed', reserved_until: null })
    .eq('order_id', orderId)
    .eq('status', 'reserved');
  if (ticketId) conf = conf.eq('id', ticketId);
  const confirmed = await conf.select('id');
  if (confirmed.error) throw new Error(`confirm: ${confirmed.error.message}`);

  const left = await client
    .from('tickets')
    .select('id')
    .eq('order_id', orderId)
    .eq('status', 'reserved')
    .limit(1);
  if (left.error) throw new Error(`remaining: ${left.error.message}`);
  if ((left.data ?? []).length === 0) {
    const paid = await client
      .from('orders')
      .update({ status: 'paid', paid_at: now })
      .eq('id', orderId)
      .eq('status', 'pending_payment');
    if (paid.error) throw new Error(`order paid: ${paid.error.message}`);
  }
  return (confirmed.data ?? []).length;
}

/**
 * Gives back the seats of reserved tickets whose hold has run out (reserved_until in the past), and cancels the orders left with no
 * open ticket. Tickets with no reserved_until (an organiser's own pending entries, older bookings) are never touched.
 * Returns the number of tickets released.
 */
export async function releaseExpired(
  client: Client,
  logger: Logger,
  eventId?: string,
  now: Date = new Date(),
): Promise<number> {
  const rpc = await client.rpc('release_expired_reservations', {
    p_event: eventId ?? null,
    p_limit: 500,
  });
  if (!rpc.error) return Number(rpc.data ?? 0);
  if (!isMissingFunction(rpc.error))
    throw new Error(`release_expired_reservations: ${rpc.error.message}`);
  warnOnce(
    logger,
    'release_expired_reservations',
    'release_expired_reservations is not applied (supabase/pending/20261218000001): releasing with plain updates',
  );

  const iso = now.toISOString();
  let find = client
    .from('tickets')
    .select('id, order_id')
    .eq('status', 'reserved')
    .not('reserved_until', 'is', null)
    .lt('reserved_until', iso)
    .limit(500);
  if (eventId) find = find.eq('event_id', eventId);
  const found = await find;
  if (found.error) throw new Error(`find: ${found.error.message}`);
  const rows = (found.data ?? []) as { id: string; order_id: string }[];
  if (rows.length === 0) return 0;

  const released = await client
    .from('tickets')
    .update({ status: 'cancelled', reserved_until: null })
    .in(
      'id',
      rows.map((r) => r.id),
    )
    .eq('status', 'reserved')
    .lt('reserved_until', iso)
    .select('id, order_id');
  if (released.error) throw new Error(`release: ${released.error.message}`);
  const done = (released.data ?? []) as { id: string; order_id: string }[];
  await cancelEmptyOrders(client, [...new Set(done.map((r) => r.order_id))]);
  return done.length;
}

/** An order with no open ticket left is cancelled (only while it is still unpaid). */
async function cancelEmptyOrders(client: Client, orderIds: string[]) {
  if (orderIds.length === 0) return;
  const open = await client
    .from('tickets')
    .select('order_id')
    .in('order_id', orderIds)
    .in('status', OPEN_TICKET);
  if (open.error) throw new Error(`open tickets: ${open.error.message}`);
  const stillOpen = new Set(
    ((open.data ?? []) as { order_id: string }[]).map((r) => r.order_id),
  );
  const empty = orderIds.filter((id) => !stillOpen.has(id));
  if (empty.length === 0) return;
  const res = await client
    .from('orders')
    .update({ status: 'cancelled', cancelled_at: new Date().toISOString() })
    .in('id', empty)
    .eq('status', 'pending_payment');
  if (res.error) throw new Error(`cancel orders: ${res.error.message}`);
}

/**
 * Undoes a booking that was written but could not be finished (a coupon that ran out a moment ago, a failed signature write):
 * its reserved tickets are cancelled, which frees the seats, and the unpaid order is cancelled. Never throws.
 */
export async function abandonOrder(
  client: Client,
  logger: Logger,
  orderId: string,
): Promise<void> {
  try {
    const res = await client
      .from('tickets')
      .update({ status: 'cancelled', reserved_until: null })
      .eq('order_id', orderId)
      .eq('status', 'reserved');
    if (res.error) throw new Error(res.error.message);
    await cancelEmptyOrders(client, [orderId]);
  } catch (err) {
    logger.error(
      `abandon order ${orderId} failed, seats stay held until swept: ${String(err)}`,
    );
  }
}
