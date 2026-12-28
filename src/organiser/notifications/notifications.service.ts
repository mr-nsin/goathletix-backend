import {
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import {
  failWith,
  isMissing,
  typed,
  type DbError,
} from '../growth/growth.shared';

/** How far back the bell looks, and how much it reads from each source. */
export const WINDOW_DAYS = 30;
export const SOURCE_LIMIT = 200;
export const ITEM_LIMIT = 50;
/** India is UTC+05:30: entries are grouped by the Indian calendar day. */
const IST_MS = 330 * 60_000;

export type NoteKind =
  'registration' | 'question' | 'waitlist' | 'change' | 'form';

export interface Note {
  id: string;
  kind: NoteKind;
  title: string;
  detail: string;
  href: string;
  at: string;
}

type EventRef = { event_name: string | null } | null;
type Answer = { data: unknown; error: DbError | null };

const name = (e: EventRef) => e?.event_name ?? 'Event';
const eventPage = (id: string, tab: string) =>
  `/organiser/events/${id}?tab=${tab}`;
const CHANGE_LABEL: Record<string, string> = {
  name: 'name',
  ticket_type: 'ticket type',
  division: 'category',
  team: 'team',
  details: 'details',
};
const FORM_LABEL: Record<string, string> = {
  volunteer: 'volunteer',
  sponsor: 'sponsor',
  feedback: 'feedback',
};

interface TicketRow {
  event_id: string;
  created_at: string;
  events: EventRef;
}

/** One item per event per day, so a busy sale does not bury everything else. */
export function registrationNotes(rows: TicketRow[]): Note[] {
  const groups = new Map<string, { row: TicketRow; count: number }>();
  for (const row of rows) {
    const day = new Date(Date.parse(row.created_at) + IST_MS)
      .toISOString()
      .slice(0, 10);
    const key = `${row.event_id}:${day}`;
    const group = groups.get(key);
    if (!group) groups.set(key, { row, count: 1 });
    else {
      group.count += 1;
      if (row.created_at > group.row.created_at) group.row = row;
    }
  }
  return [...groups.values()].map(({ row, count }) => ({
    // The newest time is part of the id: a later entry makes the group unread again.
    id: `registration:${row.event_id}:${row.created_at}`,
    kind: 'registration',
    title: count === 1 ? '1 new registration' : `${count} new registrations`,
    detail: name(row.events),
    href: eventPage(row.event_id, 'participants'),
    at: row.created_at,
  }));
}

/**
 * The organiser's header bell, worked out from data that already exists. The service key bypasses RLS,
 * so every query here is filtered by organizer_id (directly or through the event it embeds).
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async list(organizerId: string, userId: string) {
    const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000).toISOString();
    const db = this.supabase.client;
    const sources: Array<[string, PromiseLike<Answer>, (r: never) => Note[]]> =
      [
        [
          'registrations',
          db
            .from('tickets')
            .select(
              'event_id, created_at, events!inner(event_name, organizer_id)',
            )
            .eq('events.organizer_id', organizerId)
            .in('status', ['reserved', 'confirmed', 'checked_in'])
            .gte('created_at', since)
            .order('created_at', { ascending: false })
            .limit(1000),
          registrationNotes,
        ],
        [
          'questions',
          db
            .from('organiser_questions')
            .select('id, name, created_at, event:events(event_name)')
            .eq('organizer_id', organizerId)
            .eq('status', 'open')
            .gte('created_at', since)
            .order('created_at', { ascending: false })
            .limit(SOURCE_LIMIT),
          (
            rows: {
              id: string;
              name: string;
              created_at: string;
              event: EventRef;
            }[],
          ) =>
            rows.map((q) => ({
              id: `question:${q.id}`,
              kind: 'question',
              title: `${q.name} asked a question`,
              detail: name(q.event),
              href: '/organiser/questions',
              at: q.created_at,
            })),
        ],
        [
          'waitlist',
          db
            .from('events_waitlist')
            .select(
              'id, event_id, attendee_name, requested_at, events!inner(event_name, organizer_id)',
            )
            .eq('events.organizer_id', organizerId)
            .eq('status', 'waiting')
            .gte('requested_at', since)
            .order('requested_at', { ascending: false })
            .limit(SOURCE_LIMIT),
          (
            rows: {
              id: string;
              event_id: string;
              attendee_name: string;
              requested_at: string;
              events: EventRef;
            }[],
          ) =>
            rows.map((w) => ({
              id: `waitlist:${w.id}`,
              kind: 'waitlist',
              title: `${w.attendee_name} joined the waitlist`,
              detail: name(w.events),
              href: eventPage(w.event_id, 'waitlist'),
              at: w.requested_at,
            })),
        ],
        [
          'change requests',
          db
            .from('registration_change_requests')
            .select(
              'id, event_id, kind, created_at, events!inner(event_name, organizer_id)',
            )
            .eq('events.organizer_id', organizerId)
            .eq('status', 'pending')
            .gte('created_at', since)
            .order('created_at', { ascending: false })
            .limit(SOURCE_LIMIT),
          (
            rows: {
              id: string;
              event_id: string;
              kind: string;
              created_at: string;
              events: EventRef;
            }[],
          ) =>
            rows.map((c) => ({
              id: `change:${c.id}`,
              kind: 'change',
              title: `Change request: ${CHANGE_LABEL[c.kind] ?? 'details'}`,
              detail: name(c.events),
              href: eventPage(c.event_id, 'participants'),
              at: c.created_at,
            })),
        ],
        [
          'form replies',
          db
            .from('organiser_form_replies')
            .select('id, name, created_at, form:organiser_public_forms(kind)')
            .eq('organizer_id', organizerId)
            .gte('created_at', since)
            .order('created_at', { ascending: false })
            .limit(SOURCE_LIMIT),
          (
            rows: {
              id: string;
              name: string | null;
              created_at: string;
              form: { kind: string } | null;
            }[],
          ) =>
            rows.map((r) => ({
              id: `form:${r.id}`,
              kind: 'form',
              title: `${r.name?.trim() || 'Someone'} replied to your ${FORM_LABEL[r.form?.kind ?? ''] ?? 'public'} form`,
              detail: 'Public forms',
              href: '/organiser/public-forms',
              at: r.created_at,
            })),
        ],
      ];

    const answers = await Promise.all(sources.map(([, q]) => q));
    const items: Note[] = [];
    let failed = 0;
    answers.forEach(({ data, error }, i) => {
      const [label, , toNotes] = sources[i];
      if (error) {
        // A table whose SQL is not applied yet simply has nothing to show.
        if (isMissing(error)) return;
        failed += 1;
        this.logger.error(`bell ${label} -> ${error.code ?? 'error'}`);
        return;
      }
      items.push(...toNotes(typed<never>(data ?? [])));
    });
    if (failed === sources.length)
      throw new InternalServerErrorException('Could not load notifications');

    const mark = await this.readMark(organizerId, userId);
    return {
      items: items
        .sort((a, b) => b.at.localeCompare(a.at))
        .slice(0, ITEM_LIMIT),
      read_before: mark.readBefore,
      stored: mark.stored,
      partial: failed > 0,
    };
  }

  /** Marks everything up to `before` (never later than now) as read by this person. */
  async markRead(organizerId: string, userId: string, before: string) {
    const at = new Date(Math.min(Date.parse(before), Date.now())).toISOString();
    const { error } = await this.supabase.client
      .from('organiser_notification_reads')
      .upsert(
        { organizer_id: organizerId, user_id: userId, read_before: at },
        { onConflict: 'organizer_id,user_id' },
      );
    if (error) {
      // Table not there yet: the browser keeps the mark until the SQL is applied.
      if (isMissing(error)) return { read_before: at, stored: false };
      failWith(this.logger, 'save the read mark', error);
    }
    return { read_before: at, stored: true };
  }

  private async readMark(organizerId: string, userId: string) {
    const { data, error } = await this.supabase.client
      .from('organiser_notification_reads')
      .select('read_before')
      .eq('organizer_id', organizerId)
      .eq('user_id', userId)
      .maybeSingle<{ read_before: string }>();
    if (error) {
      if (!isMissing(error))
        this.logger.error(`bell read mark -> ${error.code ?? 'error'}`);
      return { readBefore: null, stored: false };
    }
    return { readBefore: data?.read_before ?? null, stored: true };
  }
}
