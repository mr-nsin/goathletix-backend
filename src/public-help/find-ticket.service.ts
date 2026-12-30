import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { transferredTickets } from '../common/transferred-tickets';
import { SlidingWindowLimiter } from '../common/throttle/sliding-window';
import { failWith, typed } from '../organiser/growth/growth.shared';
import { SupabaseService } from '../supabase.service';

/** One answer for every failure, so nothing says whether a registration ID exists. */
export const NOT_FOUND = 'We could not find a booking with those details.';
/** Answers never come back faster than this, so a hit and a miss look alike from outside. */
export const MIN_ANSWER_MS = 400;
/** Tries per registration ID an hour, from anywhere: guessing the contact behind a known ID gets nowhere. */
export const TRIES_PER_ID = 10;

/** The booking number (GA-YYMMDD-XXXXXX) or one ticket number (the same with -seat). */
const ID_RE = /^GA-\d{6}-[0-9A-Z]{6}(-\d{1,4})?$/;

interface OrderRow {
  id: string;
  buyer_email: string | null;
  buyer_phone: string | null;
}
interface TicketRow {
  id: string;
  ticket_number: string;
  qr_token: string;
  participants: { email: string | null; phone: string | null } | null;
}

const lastTen = (v: string | null | undefined) =>
  (v ?? '').replace(/\D/g, '').slice(-10);

/** An email (case ignored) or a mobile (last 10 digits). Anything else matches nobody. */
export function contactMatches(
  given: string,
  email: string | null | undefined,
  phone: string | null | undefined,
): boolean {
  const value = given.trim();
  if (value.includes('@'))
    return !!email && email.trim().toLowerCase() === value.toLowerCase();
  if (!/^[+\d\s()-]+$/.test(value)) return false;
  const digits = lastTen(value);
  return digits.length === 10 && digits === lastTen(phone);
}

@Injectable()
export class FindTicketService {
  private readonly logger = new Logger(FindTicketService.name);
  private readonly tries = new SlidingWindowLimiter(TRIES_PER_ID, 3_600_000);

  constructor(private readonly supabase: SupabaseService) {}

  /** Returns only ticket page paths (/t/<token>). No name, no status, no contact. */
  async find(registrationId: unknown, contact: unknown) {
    const started = Date.now();
    const links = await this.match(registrationId, contact);
    const wait = MIN_ANSWER_MS - (Date.now() - started);
    if (wait > 0) await new Promise((done) => setTimeout(done, wait));
    if (links.length === 0) throw new NotFoundException(NOT_FOUND);
    return { links };
  }

  private async match(rawId: unknown, contact: unknown): Promise<string[]> {
    if (typeof rawId !== 'string' || typeof contact !== 'string') return [];
    const id = rawId.trim().toUpperCase();
    if (!ID_RE.test(id) || !contact.trim() || contact.length > 160) return [];
    const orderNumber = id.split('-').slice(0, 3).join('-');
    if (!this.tries.hit(orderNumber).allowed) return [];

    const order = await this.supabase.client
      .from('orders')
      .select('id, buyer_email, buyer_phone')
      .eq('order_number', orderNumber)
      .maybeSingle();
    if (order.error) failWith(this.logger, 'look up the booking', order.error);
    const row = typed<OrderRow | null>(order.data);
    if (!row) return [];

    const found = await this.supabase.client
      .from('tickets')
      .select('id, ticket_number, qr_token, participants(email, phone)')
      .eq('order_id', row.id)
      .order('ticket_number', { ascending: true })
      .range(0, 99);
    if (found.error) failWith(this.logger, 'look up the booking', found.error);
    const buyer = contactMatches(contact, row.buyer_email, row.buyer_phone);
    const rows = typed<TicketRow[]>(found.data ?? []);
    // A transferred entry opens only for its new holder, not for the person who booked it.
    const moved = buyer
      ? await transferredTickets(
          this.supabase,
          this.logger,
          rows.map((t) => t.id),
        )
      : new Set<string>();
    return (
      rows
        .filter((t) => id === orderNumber || t.ticket_number === id)
        // The person who booked may open every ticket of the booking; a participant only their own.
        .filter(
          (t) =>
            (buyer && !moved.has(t.id)) ||
            contactMatches(
              contact,
              t.participants?.email,
              t.participants?.phone,
            ),
        )
        .map((t) => `/t/${t.qr_token}`)
    );
  }
}
