import { Injectable, Logger } from '@nestjs/common';
import {
  assertEvent,
  failWith,
  isMissing,
} from '../organiser/growth/growth.shared';
import { SupabaseService } from '../supabase.service';

const ROWS = 1000;

export interface LedgerEntry {
  at: string;
  type: 'payment' | 'refund';
  order_number: string;
  event_id: string;
  event_name: string;
  /** Positive: collected online. Negative: sent back to the buyer. */
  amount_inr: number;
  /** Fees charged to the buyer on top of the ticket (payments only). */
  fee_inr: number;
  status: string;
  /** An online payment for a booking the organiser had also marked as paid by hand: the buyer may have paid twice. */
  also_marked_paid?: boolean;
}

interface Source {
  amount_inr: number;
  status: string;
  created_at: string;
  refunds: { amount_inr: number; status: string; created_at: string }[] | null;
  orders: {
    order_number: string;
    fee_inr: number;
    event_context_id: string;
    tickets?: { id: string }[] | null;
    events: { event_name: string; organizer_id: string } | null;
  } | null;
}

/**
 * A statement of money collected online for this organiser's events and sent back. Read only: no payout is made or
 * scheduled here, and money taken at a desk or by bank is not in it.
 */
@Injectable()
export class LedgerService {
  private readonly logger = new Logger(LedgerService.name);

  constructor(private readonly supabase: SupabaseService) {}

  /** Add-ons bought for one event, so the organiser knows what to hand to whom. */
  async addons(organizerId: string, eventId: string) {
    await assertEvent(this.supabase, this.logger, organizerId, eventId);
    const { data, error } = await this.supabase.client
      .from('ticket_addons')
      .select(
        'ticket_id, name_snapshot, amount_inr, tickets!inner(event_id, ticket_number, attendee_name, status)',
      )
      .eq('tickets.event_id', eventId)
      .limit(ROWS * 5);
    if (error) {
      if (isMissing(error)) return { data: [] };
      failWith(this.logger, 'load the add-ons', error);
    }
    type Line = {
      ticket_id: string;
      name_snapshot: string;
      amount_inr: number;
      tickets: {
        event_id: string;
        ticket_number: string;
        attendee_name: string | null;
        status: string;
      } | null;
    };
    return {
      data: ((data ?? []) as unknown as Line[])
        .filter((l) => l.tickets?.event_id === eventId)
        .map((l) => ({
          ticket_id: l.ticket_id,
          ticket_number: l.tickets!.ticket_number,
          attendee_name: l.tickets!.attendee_name,
          status: l.tickets!.status,
          name: l.name_snapshot,
          amount_inr: l.amount_inr,
        })),
    };
  }

  /** Ticket ids this organiser's team marked as paid by hand. A failed read only drops the warning. */
  private async markedByHand(organizerId: string): Promise<Set<string>> {
    const { data, error } = await this.supabase.client
      .from('organizer_audit_log')
      .select('entity_id')
      .eq('organizer_id', organizerId)
      .eq('action', 'registration.mark_paid')
      .limit(ROWS * 5);
    if (error) this.logger.warn(`marked paid: ${error.message}`);
    return new Set(
      ((data ?? []) as { entity_id: string }[]).map((r) => r.entity_id),
    );
  }

  async statement(organizerId: string) {
    const { data, error } = await this.supabase.client
      .from('payments')
      .select(
        'amount_inr, status, created_at, refunds(amount_inr, status, created_at), orders!inner(order_number, fee_inr, event_context_id, tickets(id), events!inner(event_name, organizer_id))',
      )
      .eq('orders.events.organizer_id', organizerId)
      .in('status', ['captured', 'refunded', 'partially_refunded'])
      .order('created_at', { ascending: false })
      .limit(ROWS);
    if (error && !isMissing(error))
      failWith(this.logger, 'load the statement', error);
    const byHand = await this.markedByHand(organizerId);
    const entries: LedgerEntry[] = [];
    for (const p of (data ?? []) as unknown as Source[]) {
      const order = p.orders;
      if (!order?.events || order.events.organizer_id !== organizerId) continue;
      const base = {
        order_number: order.order_number,
        event_id: order.event_context_id,
        event_name: order.events.event_name,
      };
      entries.push({
        ...base,
        at: p.created_at,
        type: 'payment',
        amount_inr: p.amount_inr,
        fee_inr: order.fee_inr,
        status: 'collected',
        also_marked_paid: (order.tickets ?? []).some((t) => byHand.has(t.id)),
      });
      for (const r of p.refunds ?? []) {
        if (r.status === 'failed') continue;
        entries.push({
          ...base,
          at: r.created_at,
          type: 'refund',
          amount_inr: -r.amount_inr,
          fee_inr: 0,
          status: r.status,
        });
      }
    }
    entries.sort((a, b) => b.at.localeCompare(a.at));
    const collected = entries
      .filter((e) => e.type === 'payment')
      .reduce((n, e) => n + e.amount_inr, 0);
    const refunded = -entries
      .filter((e) => e.type === 'refund')
      .reduce((n, e) => n + e.amount_inr, 0);
    return {
      entries,
      totals: {
        collected_inr: collected,
        refunded_inr: refunded,
        buyer_fees_inr: entries.reduce((n, e) => n + e.fee_inr, 0),
        balance_inr: collected - refunded,
        paid_out_inr: 0,
      },
      /** Payments to check: also recorded as paid by hand. */
      possible_double_payments: entries.filter((e) => e.also_marked_paid)
        .length,
      truncated: (data?.length ?? 0) >= ROWS,
    };
  }
}
