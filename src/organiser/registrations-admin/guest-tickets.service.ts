import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { timingSafeEqual } from 'crypto';
import {
  changesClosed,
  FIELD_LOCKED,
  lockedFields,
} from '../../registrations/changes-window';
import { SupabaseService } from '../../supabase.service';
import type { GuestRequestDto } from './dto/registrations-admin.dto';

const OPEN_TICKET = ['reserved', 'confirmed', 'checked_in'];
const QR_PREFIX = 'GA1.';

/** Keep only the first and last letter of each name part so the page never exposes the full name. */
export function maskName(name: string | null | undefined): string {
  if (!name) return '';
  return name
    .split(/\s+/)
    .map((part) =>
      part.length <= 2
        ? part
        : `${part[0]}${'*'.repeat(part.length - 2)}${part[part.length - 1]}`,
    )
    .join(' ');
}

/** Pull the token out of a GA1.<token> payload. Hex, 1..64 chars. */
export function parseGuestToken(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const token = trimmed.startsWith(QR_PREFIX)
    ? trimmed.slice(QR_PREFIX.length)
    : trimmed;
  if (!/^[a-f0-9]{1,64}$/i.test(token)) return null;
  return token.toLowerCase();
}

/** Constant-time compare of two hex tokens of the same shape. */
function sameToken(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  try {
    return timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
  } catch {
    return false;
  }
}

interface GuestTicketRow {
  id: string;
  event_id: string;
  participant_id: string | null;
  qr_token: string;
  status: string;
  attendee_name: string | null;
  category: {
    label: string;
  } | null;
  event: {
    id: string;
    event_name: string | null;
    slug: string | null;
    start_date: string | null;
    end_date: string | null;
    event_date: string | null;
    city: string | null;
    venue: string | null;
    status: string | null;
  } | null;
}

interface SettingsRow {
  participants_can_edit: boolean | null;
  allow_cancellation: boolean | null;
}

/**
 * Guest side: a person who holds the QR link but no account can see their own booking and ask for
 * a name correction or a cancellation. The link proves possession; nothing is written without one of
 * the two allowed request kinds; the ticket id and the full attendee record are never returned.
 */
@Injectable()
export class GuestTicketsService {
  private readonly logger = new Logger(GuestTicketsService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async detail(rawToken: string) {
    const token = parseGuestToken(rawToken);
    if (!token) throw new NotFoundException('Ticket not found');
    const ticket = await this.findByToken(token);
    const ev = ticket.event;
    const date = ev?.start_date ?? ev?.event_date ?? null;
    const settings = await this.eventSettings(ticket.event_id);
    const policy = {
      allow_name_correction:
        settings?.participants_can_edit !== false &&
        !(await changesClosed(this.supabase.client, ticket.event_id)) &&
        !(await lockedFields(this.supabase.client, ticket.event_id)).includes(
          'name',
        ) &&
        OPEN_TICKET.includes(ticket.status),
      allow_cancellation:
        settings?.allow_cancellation === true &&
        OPEN_TICKET.includes(ticket.status),
    };
    return {
      status: ticket.status,
      attendee_name_masked: maskName(ticket.attendee_name),
      ticket_type: ticket.category ? { label: ticket.category.label } : null,
      event: ev
        ? {
            name: ev.event_name ?? 'Event',
            slug: ev.slug ?? null,
            date,
            end_date: ev.end_date ?? null,
            city: ev.city ?? null,
            venue: ev.venue ?? null,
            status: ev.status ?? null,
          }
        : null,
      policy,
      updates: await this.eventUpdates(ticket.event_id),
    };
  }

  /** What the organiser posted for booked people. A missing table or a failed read shows none. */
  private async eventUpdates(eventId: string) {
    const { data, error } = await this.supabase.client
      .from('event_updates')
      .select('id, title, body, created_at')
      .eq('event_id', eventId)
      .order('created_at', { ascending: false })
      .limit(30);
    if (error) return [];
    return (data ?? []) as {
      id: string;
      title: string;
      body: string;
      created_at: string;
    }[];
  }

  async createRequest(rawToken: string, dto: GuestRequestDto) {
    const token = parseGuestToken(rawToken);
    if (!token) throw new NotFoundException('Ticket not found');
    const ticket = await this.findByToken(token);
    if (!OPEN_TICKET.includes(ticket.status))
      throw new ConflictException(
        'This entry cannot be changed in its current state',
      );
    const settings = await this.eventSettings(ticket.event_id);

    if (dto.kind === 'name_correction') {
      if (
        settings?.participants_can_edit === false ||
        (await changesClosed(this.supabase.client, ticket.event_id))
      )
        throw new ConflictException(
          'The organiser has closed changes to entries for this event',
        );
      if (
        (await lockedFields(this.supabase.client, ticket.event_id)).includes(
          'name',
        )
      )
        throw new ConflictException(FIELD_LOCKED);
      const next = (dto.payload ?? '').trim();
      if (!next) throw new BadRequestException('Give the corrected name');
      if (!ticket.participant_id)
        throw new ConflictException('This entry cannot be changed');
      const ins = await this.supabase.client
        .from('registration_change_requests')
        .insert({
          event_id: ticket.event_id,
          ticket_id: ticket.id,
          participant_id: ticket.participant_id,
          kind: 'name',
          from_value: ticket.attendee_name ?? null,
          to_value: next.slice(0, 200),
          note: dto.reason ?? null,
          status: 'pending',
          requested_by_user: null,
        })
        .select('id')
        .single<{ id: string }>();
      if (ins.error?.code === '23505')
        throw new ConflictException(
          'A name correction for this entry is already waiting for the organiser',
        );
      if (ins.error) {
        this.logger.error(`guest name request -> ${ins.error.message}`);
        throw new InternalServerErrorException('Could not send the request');
      }
      return { id: ins.data?.id, kind: 'name_correction' };
    }

    // cancel
    if (settings?.allow_cancellation !== true) {
      // still record the ask: the organiser may still decide, as with the signed-in path
    }
    const ins = await this.supabase.client
      .from('registration_cancellations')
      .insert({
        event_id: ticket.event_id,
        ticket_id: ticket.id,
        requested_by: 'participant',
        requested_by_user: null,
        status: 'requested',
        reason: dto.reason ?? null,
      })
      .select('id')
      .single<{ id: string }>();
    if (ins.error) {
      if (ins.error.code === '23505')
        throw new ConflictException('A cancellation is already in progress');
      this.logger.error(`guest cancel request -> ${ins.error.message}`);
      throw new InternalServerErrorException('Could not send the request');
    }
    return { id: ins.data?.id, kind: 'cancel' };
  }

  /**
   * Look up the ticket whose qr_token matches. The database comparison uses the unique index (fast),
   * then the match is re-checked in constant time so a timing side channel cannot be learned here.
   */
  private async findByToken(token: string): Promise<GuestTicketRow> {
    const { data, error } = await this.supabase.client
      .from('tickets')
      .select(
        'id, event_id, participant_id, qr_token, status, attendee_name, category:event_categories(label), event:events(id, event_name, slug, start_date, end_date, event_date, city, venue, status)',
      )
      .eq('qr_token', token)
      .maybeSingle<GuestTicketRow>();
    if (error) {
      this.logger.error(`guest token lookup -> ${error.message}`);
      throw new InternalServerErrorException('Ticket not found');
    }
    if (!data || !sameToken(data.qr_token, token))
      throw new NotFoundException('Ticket not found');
    return data;
  }

  private async eventSettings(eventId: string): Promise<SettingsRow | null> {
    const { data, error } = await this.supabase.client
      .from('event_settings')
      .select('participants_can_edit, allow_cancellation')
      .eq('event_id', eventId)
      .maybeSingle<SettingsRow>();
    if (error) {
      this.logger.warn(`guest settings -> ${error.message}`);
      return null;
    }
    return data;
  }
}
