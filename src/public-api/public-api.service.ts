import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { verificationOn } from '../organiser/competitions/verification';
import {
  failWith,
  isMissing,
  isMissingColumn,
  typed,
} from '../organiser/growth/growth.shared';
import { SupabaseService } from '../supabase.service';

/**
 * Only these leave the building. Deliberately absent: date of birth, gender, address, phone, ID documents, photos,
 * form answers (which may hold any of them) and the ticket token, which is a credential.
 */
const REGISTRATION_COLUMNS =
  'id, ticket_number, status, bib_number, checked_in_at, created_at, attendee_name, attendee_email, participants(full_name, email), event_categories(label)';

interface RegistrationRow {
  id: string;
  ticket_number: string | null;
  status: string;
  bib_number: string | null;
  checked_in_at: string | null;
  created_at: string;
  attendee_name: string | null;
  attendee_email: string | null;
  participants: { full_name: string | null; email: string | null } | null;
  event_categories: { label: string } | null;
}

/** The ticket link and who verified stay out; `verified_at` is reduced to yes or no. */
const RESULT_COLUMNS =
  'id, bib, attendee_name, category, finish_time_ms, status, rank, uploaded_at';

interface ResultRow {
  id: string;
  bib: string | null;
  attendee_name: string;
  category: string | null;
  finish_time_ms: number | null;
  status: string;
  rank: number | null;
  uploaded_at: string;
  verified_at?: string | null;
}

type EventRow = Record<string, unknown>;

const meta = (total: number | null, page: number, limit: number) => ({
  total: total ?? 0,
  page,
  limit,
  totalPages: Math.ceil((total ?? 0) / limit),
});

/** The service key bypasses RLS, so every query here is scoped to the organiser the API key belongs to. */
@Injectable()
export class PublicApiService {
  private readonly logger = new Logger(PublicApiService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async events(organizerId: string, page: number, limit: number) {
    const from = (page - 1) * limit;
    const query = (hideDeleted: boolean) => {
      let q = this.supabase.client
        .from('events')
        .select('*', { count: 'exact' })
        .eq('organizer_id', organizerId);
      if (hideDeleted) q = q.is('deleted_at', null);
      return q.order('id').range(from, from + limit - 1);
    };
    let res = await query(true);
    if (isMissingColumn(res.error)) res = await query(false);
    if (res.error) failWith(this.logger, 'list the events', res.error);
    const data = typed<EventRow[]>(res.data ?? []).map((e) => ({
      id: e.id,
      name: e.event_name ?? null,
      sport: e.sport_type ?? null,
      status: e.status ?? null,
      publication_status: e.publication_status ?? null,
      start_date: e.start_date ?? e.event_date ?? null,
      end_date: e.end_date ?? null,
      venue: e.venue ?? null,
      city: e.city ?? null,
      state: e.state ?? null,
    }));
    return { data, meta: meta(res.count, page, limit) };
  }

  /** Uploaded results. `published` follows the event's "only verified results" switch. */
  async results(
    organizerId: string,
    eventId: string,
    page: number,
    limit: number,
  ) {
    await this.ownEvent(organizerId, eventId);
    const from = (page - 1) * limit;
    const query = (columns: string) =>
      this.supabase.client
        .from('events_results')
        .select(columns, { count: 'exact' })
        .eq('event_id', eventId)
        .order('id')
        .range(from, from + limit - 1);
    let res = await query(`${RESULT_COLUMNS}, verified_at`);
    if (isMissing(res.error)) res = await query(RESULT_COLUMNS);
    if (res.error) {
      // Results are not set up in this database: there are none to list.
      if (isMissing(res.error)) return { data: [], meta: meta(0, page, limit) };
      failWith(this.logger, 'list the results', res.error);
    }
    const onlyVerified = await verificationOn(this.supabase.client, eventId);
    const data = typed<ResultRow[]>(res.data ?? []).map((r) => ({
      id: r.id,
      bib: r.bib,
      name: r.attendee_name,
      category: r.category,
      finish_time_ms: r.finish_time_ms,
      status: r.status,
      rank: r.rank,
      verified: Boolean(r.verified_at),
      published: !onlyVerified || Boolean(r.verified_at),
      uploaded_at: r.uploaded_at,
    }));
    return { data, meta: meta(res.count, page, limit) };
  }

  /** Another organiser's event answers exactly like one that does not exist. */
  private async ownEvent(organizerId: string, eventId: string) {
    const event = await this.supabase.client
      .from('events')
      .select('*')
      .eq('id', eventId)
      .eq('organizer_id', organizerId)
      .maybeSingle<EventRow>();
    if (event.error) failWith(this.logger, 'look up the event', event.error);
    if (!event.data || event.data.deleted_at)
      throw new NotFoundException('Event not found');
  }

  async registrations(
    organizerId: string,
    eventId: string,
    page: number,
    limit: number,
  ) {
    await this.ownEvent(organizerId, eventId);
    const from = (page - 1) * limit;
    const res = await this.supabase.client
      .from('tickets')
      .select(REGISTRATION_COLUMNS, { count: 'exact' })
      .eq('event_id', eventId)
      .order('id')
      .range(from, from + limit - 1);
    if (res.error) failWith(this.logger, 'list the registrations', res.error);
    const data = typed<RegistrationRow[]>(res.data ?? []).map((t) => ({
      id: t.id,
      ticket_number: t.ticket_number,
      status: t.status,
      name: t.participants?.full_name ?? t.attendee_name,
      email: t.participants?.email ?? t.attendee_email,
      ticket_type: t.event_categories?.label ?? null,
      bib_number: t.bib_number,
      checked_in_at: t.checked_in_at,
      registered_at: t.created_at,
    }));
    return { data, meta: meta(res.count, page, limit) };
  }
}
