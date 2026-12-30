import {
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { transferredTickets } from '../../common/transferred-tickets';
import { lockedFields } from '../../registrations/changes-window';
import { qrPayload } from '../../registrations/registrations.logic';
import { SupabaseService } from '../../supabase.service';

const OPEN_TICKET = ['reserved', 'confirmed', 'checked_in'];
const LIVE_EVENT_STATUSES_BLOCKING = ['cancelled', 'postponed', 'paused'];

const TICKET_COLUMNS =
  'id, event_id, order_id, category_id, status, price_inr, discount_inr, fee_inr, qr_token, attendee_user_id, bib_number, attendee_name, checked_in_at, created_at, event:events(*), category:event_categories(id, label, price_inr)';

interface EventRow {
  id: string;
  event_name?: string | null;
  slug?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  event_date?: string | null;
  original_start_date?: string | null;
  city?: string | null;
  venue?: string | null;
  status?: string | null;
  cancel_reason?: string | null;
}

interface TicketRow {
  id: string;
  attendee_user_id?: string | null;
  event_id: string;
  order_id: string;
  category_id: string;
  status: string;
  price_inr: number;
  discount_inr: number | null;
  fee_inr: number | null;
  qr_token: string;
  bib_number: string | null;
  attendee_name: string;
  checked_in_at: string | null;
  created_at: string;
  event: EventRow | null;
  category: { id: string; label: string; price_inr: number | null } | null;
}

interface CategoryRow {
  id: string;
  label: string;
  price_inr: number | null;
  capacity: number | null;
  slots_taken: number | null;
  is_sold_out: boolean | null;
  is_hidden?: boolean | null;
}

/** What the person may do with this booking, so the screen can explain it in plain words. */
export interface HolderPolicy {
  /** The organiser lets participants ask for changes (name, ticket type). */
  can_request_changes: boolean;
  changes_locked_at: string | null;
  allow_transfer: boolean;
  allow_cancellation: boolean;
  refund_on_cancel: boolean;
  /** The event itself is cancelled, postponed or paused. */
  event_disrupted: boolean;
  /** Details the organiser does not let participants change. */
  locked_fields: string[];
}

/** An event with a date: the first of start_date, event_date (the live database has event_date). */
export function eventDate(e: EventRow): string | null {
  return e.start_date ?? e.event_date ?? null;
}

/** True when the ticket type has no seat left. Capacity is the truth, the flag is the organiser's switch. */
export function categoryFull(c: {
  capacity: number | null;
  slots_taken: number | null;
  is_sold_out: boolean | null;
}): boolean {
  if (c.is_sold_out) return true;
  return c.capacity != null && (c.slots_taken ?? 0) >= c.capacity;
}

function shapeEvent(e: EventRow | null) {
  if (!e) return null;
  return {
    id: e.id,
    name: e.event_name ?? 'Event',
    slug: e.slug ?? null,
    date: eventDate(e),
    end_date: e.end_date ?? null,
    original_date: e.original_start_date ?? null,
    city: e.city ?? null,
    venue: e.venue ?? null,
    status: e.status ?? null,
    cancel_reason: e.cancel_reason ?? null,
  };
}

/**
 * Holder side, read only: a signed-in person's own tickets, one ticket with everything the Manage booking panel
 * needs, and the status of each request they sent. The service key bypasses RLS, so every query is scoped to the
 * caller's own buyer / attendee id first.
 */
@Injectable()
export class HolderTicketsService {
  private readonly logger = new Logger(HolderTicketsService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async list(userId: string) {
    const { data, error } = await this.supabase.client
      .from('tickets')
      .select(TICKET_COLUMNS)
      .or(`buyer_id.eq.${userId},attendee_user_id.eq.${userId}`)
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) this.fail('list', error);
    const rows = (data ?? []) as unknown as TicketRow[];
    const moved = await this.handedOn(userId, rows);
    return { data: rows.map((t) => this.shape(t, moved.has(t.id))) };
  }

  async detail(userId: string, ticketId: string) {
    const { data, error } = await this.supabase.client
      .from('tickets')
      .select(TICKET_COLUMNS)
      .eq('id', ticketId)
      .or(`buyer_id.eq.${userId},attendee_user_id.eq.${userId}`)
      .maybeSingle();
    if (error) this.fail('detail', error);
    const ticket = data as unknown as TicketRow | null;
    if (!ticket) throw new NotFoundException('Entry not found');

    const [types, policy, requests, certificates, design] = await Promise.all([
      this.ticketTypes(ticket),
      this.policy(ticket),
      this.requests(ticket),
      this.certificates(ticket),
      this.ticketDesign(ticket),
    ]);
    const moved = (await this.handedOn(userId, [ticket])).has(ticket.id);
    return {
      ...this.shape(ticket, moved),
      ticket_types: types,
      policy,
      requests,
      certificates: moved ? [] : certificates,
      ticket_design: design,
    };
  }

  /** GET /me/tickets/:ticketId/requests: every change and cancellation request on this ticket. */
  async requestsFor(userId: string, ticketId: string) {
    const { data, error } = await this.supabase.client
      .from('tickets')
      .select('id, event_id, price_inr')
      .eq('id', ticketId)
      .or(`buyer_id.eq.${userId},attendee_user_id.eq.${userId}`)
      .maybeSingle();
    if (error) this.fail('requests ticket', error);
    if (!data) throw new NotFoundException('Entry not found');
    return {
      data: await this.requests(data),
    };
  }

  /** Entries this account booked that now belong to someone else: it keeps the record, not the pass. */
  private handedOn(userId: string, rows: TicketRow[]) {
    return transferredTickets(
      this.supabase,
      new Logger(HolderTicketsService.name),
      rows.filter((t) => t.attendee_user_id !== userId).map((t) => t.id),
    );
  }

  private shape(t: TicketRow, moved = false) {
    return {
      id: t.id,
      status: t.status,
      attendee_name: t.attendee_name,
      bib_number: t.bib_number,
      price_inr: t.price_inr,
      discount_inr: t.discount_inr ?? 0,
      fee_inr: t.fee_inr ?? 0,
      checked_in_at: t.checked_in_at,
      created_at: t.created_at,
      ticket_type: t.category
        ? {
            id: t.category.id,
            label: t.category.label,
            price_inr: t.category.price_inr,
          }
        : null,
      /** What the QR code encodes. Show it as a QR image; it is only useful while the ticket is open. */
      qr_payload:
        !moved && OPEN_TICKET.includes(t.status) ? qrPayload(t.qr_token) : null,
      event: shapeEvent(t.event),
    };
  }

  /** Other ticket types of the same event, with the price difference and whether each is full. */
  private async ticketTypes(ticket: TicketRow) {
    const { data, error } = await this.supabase.client
      .from('event_categories')
      .select('id, label, price_inr, capacity, slots_taken, is_sold_out')
      .eq('event_id', ticket.event_id)
      .order('sort_order', { ascending: true });
    if (error) this.fail('ticket types', error);
    return ((data ?? []) as unknown as CategoryRow[]).map((c) => ({
      id: c.id,
      label: c.label,
      price_inr: c.price_inr ?? 0,
      price_difference_inr: (c.price_inr ?? 0) - ticket.price_inr,
      full: categoryFull(c),
      current: c.id === ticket.category_id,
    }));
  }

  /** Certificates the organiser issued for this entry. A failure leaves the ticket itself usable. */
  private async certificates(ticket: TicketRow) {
    if (!OPEN_TICKET.includes(ticket.status)) return [];
    const { data, error } = await this.supabase.client
      .from('certificate_issues')
      .select(
        'id, verification_code, issued_at, position, result_text, ticket:tickets(team_name), template:certificate_templates(name, kind, title, body, signatory_name, signatory_role, accent, orientation, show_team, show_position, show_result, result_label)',
      )
      .eq('ticket_id', ticket.id)
      .eq('status', 'issued')
      .order('issued_at', { ascending: false });
    if (error) this.logger.warn(`certificates -> ${error.code ?? 'error'}`);
    return data ?? [];
  }

  /** The pass design the organiser saved for this event; null when none was saved. */
  private async ticketDesign(ticket: TicketRow) {
    const { data, error } = await this.supabase.client
      .from('event_ticket_designs')
      .select('accent, theme, fields, show_qr, tagline, note')
      .eq('event_id', ticket.event_id)
      .maybeSingle();
    if (error) this.logger.warn(`ticket design -> ${error.code ?? 'error'}`);
    return data ?? null;
  }

  private async policy(ticket: TicketRow): Promise<HolderPolicy> {
    const { data, error } = await this.supabase.client
      .from('event_settings')
      .select(
        'participants_can_edit, edit_locked_at, allow_transfer, allow_cancellation, refund_on_cancel',
      )
      .eq('event_id', ticket.event_id)
      .maybeSingle();
    if (error) this.logger.warn(`policy -> ${error.code ?? 'error'}`);
    const s = (data ?? {}) as {
      participants_can_edit?: boolean;
      edit_locked_at?: string | null;
      allow_transfer?: boolean;
      allow_cancellation?: boolean;
      refund_on_cancel?: boolean;
    };
    const lockedAt = s.edit_locked_at ?? null;
    const locked =
      lockedAt != null && new Date(lockedAt).getTime() <= Date.now();
    const status = ticket.event?.status ?? '';
    return {
      can_request_changes: s.participants_can_edit !== false && !locked,
      changes_locked_at: lockedAt,
      allow_transfer: s.allow_transfer === true,
      allow_cancellation: s.allow_cancellation === true,
      refund_on_cancel: s.refund_on_cancel === true,
      event_disrupted: LIVE_EVENT_STATUSES_BLOCKING.includes(status),
      locked_fields: await lockedFields(this.supabase.client, ticket.event_id),
    };
  }

  private async requests(ticket: Pick<TicketRow, 'id'>) {
    const [changes, cancellations] = await Promise.all([
      this.supabase.client
        .from('registration_change_requests')
        .select(
          'id, kind, from_value, to_value, to_category_id, note, status, decision_note, decided_at, applied_at, created_at',
        )
        .eq('ticket_id', ticket.id)
        .order('created_at', { ascending: false })
        .limit(50),
      this.supabase.client
        .from('registration_cancellations')
        .select(
          'id, status, reason, refund_amount_inr, refund_status, refund_note, decided_at, created_at',
        )
        .eq('ticket_id', ticket.id)
        .order('created_at', { ascending: false })
        .limit(20),
    ]);
    if (changes.error) this.fail('change requests', changes.error);
    if (cancellations.error)
      this.fail('cancellation requests', cancellations.error);

    const changeRows = (changes.data ?? []) as unknown as {
      to_category_id: string | null;
    }[];
    const ids = [
      ...new Set(changeRows.map((r) => r.to_category_id).filter(Boolean)),
    ] as string[];
    const names = new Map<string, { label: string; price_inr: number }>();
    if (ids.length > 0) {
      const cats = await this.supabase.client
        .from('event_categories')
        .select('id, label, price_inr')
        .in('id', ids);
      for (const c of (cats.data ?? []) as unknown as {
        id: string;
        label: string;
        price_inr: number | null;
      }[]) {
        names.set(c.id, { label: c.label, price_inr: c.price_inr ?? 0 });
      }
    }
    return [
      ...changeRows.map((r) => ({
        ...r,
        type: 'change' as const,
        to_ticket_type: r.to_category_id
          ? (names.get(r.to_category_id) ?? null)
          : null,
      })),
      ...((cancellations.data ?? []) as unknown[]).map((r) => ({
        ...(r as Record<string, unknown>),
        type: 'cancellation' as const,
      })),
    ].sort((a, b) => {
      const at = String((a as { created_at?: string }).created_at ?? '');
      const bt = String((b as { created_at?: string }).created_at ?? '');
      return bt.localeCompare(at);
    });
  }

  private fail(action: string, error: { message: string }): never {
    this.logger.error(`${action} -> ${error.message}`);
    throw new InternalServerErrorException('Could not load your tickets');
  }
}
