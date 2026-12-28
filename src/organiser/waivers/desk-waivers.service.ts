import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { isIsoDate, istToday } from '../../registrations/registrations.logic';
import { ageOnDay } from '../../registrations/sale-rules';
import { SupabaseService } from '../../supabase.service';
import type { DeskSignatureDto } from './dto/waiver.dto';
import { mergeWaiverText, WaiversService } from './waivers.service';

interface Ticket {
  id: string;
  event_id: string;
  status: string;
  attendee_name: string;
  bib_number: string | null;
  participant: { birth_date: string | null } | null;
  event: {
    event_name: string;
    city: string | null;
    start_date: string | null;
    organizer_id: string;
  } | null;
}

interface Waiver {
  id: string;
  name: string;
  body: string;
  guardian_body: string | null;
  is_required: boolean;
  has_minor_clause: boolean;
  applies_to_all_events: boolean;
  version: number;
  waiver_events: { event_id: string }[] | null;
}

interface Signature {
  waiver_id: string;
  waiver_version: number;
  signed_as: string;
  signer_name: string;
  guardian_relation: string | null;
  method: string;
  signed_at: string;
  recorded_by: string | null;
}

/**
 * Waiver signing at the check-in desk: the waivers one participant must have signed on their current
 * version, and recording a signature (a guardian signs for a minor). Staff with the check-in permission;
 * check-in members limited to chosen events are limited here too (the guard reads :eventId).
 */
@Injectable()
export class DeskWaiversService {
  private readonly logger = new Logger(DeskWaiversService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly waivers: WaiversService,
  ) {}

  async forTicket(organizerId: string, eventId: string, ticketId: string) {
    const { ticket, minor } = await this.ticket(organizerId, eventId, ticketId);
    const waivers = await this.covering(organizerId, eventId);
    const sigs = waivers.length ? await this.signatures(ticketId) : [];
    const names = await this.names(sigs.map((s) => s.recorded_by));
    return {
      attendee_name: ticket.attendee_name,
      minor,
      waivers: waivers.map((w) => {
        const s = sigs.find(
          (x) => x.waiver_id === w.id && x.waiver_version === w.version,
        );
        const guardian =
          minor === true && w.has_minor_clause && !!w.guardian_body;
        return {
          id: w.id,
          name: w.name,
          version: w.version,
          required: w.is_required,
          needs_guardian: guardian,
          // Age unknown: the desk may still choose a guardian, so it needs that text too.
          guardian_text:
            minor === null && w.has_minor_clause && w.guardian_body
              ? mergeWaiverText(w.guardian_body, {
                  name: '________',
                  event: ticket.event?.event_name ?? '',
                  city: ticket.event?.city ?? '',
                  date: ticket.event?.start_date ?? '',
                })
              : null,
          text: mergeWaiverText(
            guardian ? (w.guardian_body as string) : w.body,
            {
              name: guardian ? '________' : ticket.attendee_name,
              event: ticket.event?.event_name ?? '',
              city: ticket.event?.city ?? '',
              date: ticket.event?.start_date ?? '',
            },
          ),
          signature: s
            ? {
                signed_as: s.signed_as,
                signer_name: s.signer_name,
                guardian_relation: s.guardian_relation,
                method: s.method,
                signed_at: s.signed_at,
                recorded_by:
                  (s.recorded_by && names.get(s.recorded_by)) ?? null,
              }
            : null,
        };
      }),
    };
  }

  async record(
    organizerId: string,
    eventId: string,
    userId: string,
    ticketId: string,
    waiverId: string,
    dto: DeskSignatureDto,
  ) {
    const { minor } = await this.ticket(organizerId, eventId, ticketId);
    const waiver = (await this.covering(organizerId, eventId)).find(
      (w) => w.id === waiverId,
    );
    if (!waiver) throw new NotFoundException('Waiver not found');
    if (dto.version !== waiver.version)
      throw new ConflictException(
        'The waiver text has changed. Read it again before signing',
      );
    const signedAs = dto.signedAs ?? 'participant';
    if (signedAs === 'guardian' && minor === false)
      throw new BadRequestException(
        'A guardian signs only for a participant under 18',
      );
    if (
      signedAs === 'participant' &&
      minor === true &&
      waiver.has_minor_clause &&
      waiver.guardian_body
    )
      throw new BadRequestException(
        'This participant is under 18: a parent or guardian must sign',
      );
    await this.waivers.recordOffline(
      organizerId,
      userId,
      ticketId,
      waiverId,
      dto,
    );
    return this.forTicket(organizerId, eventId, ticketId);
  }

  /** The ticket must be of this event, and the event of this organiser. `minor` is null when unknown. */
  private async ticket(organizerId: string, eventId: string, ticketId: string) {
    const { data, error } = await this.supabase.client
      .from('tickets')
      .select(
        'id, event_id, status, attendee_name, bib_number, participant:participants(birth_date), event:events!inner(event_name, city, start_date, organizer_id)',
      )
      .eq('id', ticketId)
      .eq('event_id', eventId)
      .eq('event.organizer_id', organizerId)
      .maybeSingle();
    if (error) this.fail('ticket', error.message);
    const ticket = data as unknown as Ticket | null;
    if (!ticket || ticket.event?.organizer_id !== organizerId)
      throw new NotFoundException('Participant not found');
    const born = ticket.participant?.birth_date?.slice(0, 10);
    const minor =
      born && isIsoDate(born)
        ? ageOnDay(born, {}, ticket.event.start_date ?? istToday()) < 18
        : null;
    return { ticket, minor };
  }

  private async covering(organizerId: string, eventId: string) {
    const { data, error } = await this.supabase.client
      .from('waivers')
      .select(
        'id, name, body, guardian_body, is_required, has_minor_clause, applies_to_all_events, version, waiver_events(event_id)',
      )
      .eq('organizer_id', organizerId)
      .eq('is_active', true)
      .order('name', { ascending: true });
    if (error) this.fail('waivers', error.message);
    return ((data ?? []) as unknown as Waiver[]).filter(
      (w) =>
        w.applies_to_all_events ||
        (w.waiver_events ?? []).some((e) => e.event_id === eventId),
    );
  }

  private async signatures(ticketId: string) {
    const { data, error } = await this.supabase.client
      .from('waiver_signatures')
      .select(
        'waiver_id, waiver_version, signed_as, signer_name, guardian_relation, method, signed_at, recorded_by',
      )
      .eq('ticket_id', ticketId);
    if (error) this.fail('signatures', error.message);
    return (data ?? []) as unknown as Signature[];
  }

  private async names(ids: Array<string | null>) {
    const unique = [...new Set(ids.filter((i): i is string => !!i))];
    const out = new Map<string, string>();
    if (!unique.length) return out;
    const { data } = await this.supabase.client
      .from('profiles')
      .select('id, full_name')
      .in('id', unique);
    for (const p of (data ?? []) as {
      id: string;
      full_name: string | null;
    }[]) {
      const name = p.full_name?.trim();
      if (name && !name.includes('@')) out.set(p.id, name);
    }
    return out;
  }

  private fail(what: string, message: string): never {
    this.logger.error(`${what} -> ${message}`);
    throw new InternalServerErrorException('Could not load the waivers');
  }
}
