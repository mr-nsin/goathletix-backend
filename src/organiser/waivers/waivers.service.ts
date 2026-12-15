import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'crypto';
import { SupabaseService } from '../../supabase.service';
import { cast, writeAudit } from './audit-log';
import {
  CreateWaiverDto,
  RecordSignatureDto,
  UpdateWaiverDto,
} from './dto/waiver.dto';

const WAIVER_COLUMNS =
  'id, name, body, is_required, has_minor_clause, guardian_body, applies_to_all_events, is_active, version, created_at, updated_at, waiver_events(event_id)';
const ACTIVE_TICKET = ['reserved', 'confirmed', 'checked_in'];

interface DbError {
  code?: string;
  message: string;
}

export interface WaiverRow {
  id: string;
  body: string;
  guardian_body: string | null;
  is_required: boolean;
  has_minor_clause: boolean;
  applies_to_all_events: boolean;
  is_active: boolean;
  version: number;
  [column: string]: unknown;
}

interface EventRow {
  id: string;
  event_name: string;
  city: string | null;
  start_date: string | null;
}

/** Fills the merge fields a waiver text may carry. Unknown fields are left as written. */
export function mergeWaiverText(
  text: string,
  fields: Record<string, string>,
): string {
  return text.replace(/\{(name|event|city|date)\}/g, (_, key: string) => {
    return fields[key] ?? '';
  });
}

export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * Organiser-level waivers. The service key bypasses RLS, so every query is scoped by organizer_id and
 * every event, ticket and waiver id from the URL is checked against it first (404 when it is not theirs).
 */
@Injectable()
export class WaiversService {
  private readonly logger = new Logger(WaiversService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async list(organizerId: string): Promise<WaiverRow[]> {
    const { data, error } = await this.supabase.client
      .from('waivers')
      .select(WAIVER_COLUMNS)
      .eq('organizer_id', organizerId)
      .order('created_at', { ascending: false });
    if (error) this.fail('list', error);
    return data ?? [];
  }

  async create(organizerId: string, userId: string, dto: CreateWaiverDto) {
    const allEvents = dto.allEvents ?? true;
    const eventIds = dto.eventIds ?? [];
    this.assertMinorClause(dto.hasMinorClause ?? false, dto.guardianBody);
    this.assertScope(allEvents, eventIds);
    if (!allEvents) await this.assertEvents(organizerId, eventIds);

    const { data, error } = await this.supabase.client
      .from('waivers')
      .insert({
        organizer_id: organizerId,
        name: dto.name,
        body: dto.body,
        is_required: dto.required ?? true,
        has_minor_clause: dto.hasMinorClause ?? false,
        guardian_body: dto.guardianBody ?? null,
        applies_to_all_events: allEvents,
        created_by: userId,
      })
      .select('id')
      .single();
    if (error) this.fail('create', error);
    const { id } = cast<{ id: string }>(data);

    if (!allEvents) {
      const linked = await this.supabase.client
        .from('waiver_events')
        .insert(eventIds.map((event_id) => ({ waiver_id: id, event_id })));
      if (linked.error) this.fail('create events', linked.error);
    }
    await writeAudit(this.supabase, this.logger, {
      organizerId,
      actorUserId: userId,
      action: 'waiver.create',
      entityType: 'waiver',
      entityId: id,
      summary: 'Waiver created',
      changes: { allEvents, events: eventIds.length },
    });
    return this.get(organizerId, id);
  }

  async update(
    organizerId: string,
    userId: string,
    waiverId: string,
    dto: UpdateWaiverDto,
  ) {
    const current = await this.requireWaiver(organizerId, waiverId);
    const changed = Object.keys(dto);
    if (changed.length === 0) {
      throw new BadRequestException('Nothing to change');
    }
    const hasMinor = dto.hasMinorClause ?? current.has_minor_clause;
    this.assertMinorClause(hasMinor, dto.guardianBody ?? current.guardian_body);
    const allEvents = dto.allEvents ?? current.applies_to_all_events;
    const currentIds = await this.linkedEvents(waiverId);
    const eventIds = dto.eventIds ?? currentIds;
    this.assertScope(allEvents, eventIds);
    if (!allEvents && dto.eventIds) {
      await this.assertEvents(organizerId, dto.eventIds);
    }

    const patch: Record<string, unknown> = {};
    if (dto.name !== undefined) patch.name = dto.name;
    if (dto.body !== undefined) patch.body = dto.body;
    if (dto.required !== undefined) patch.is_required = dto.required;
    if (dto.hasMinorClause !== undefined) {
      patch.has_minor_clause = dto.hasMinorClause;
    }
    if (dto.guardianBody !== undefined) patch.guardian_body = dto.guardianBody;
    if (dto.allEvents !== undefined) patch.applies_to_all_events = allEvents;
    if (dto.isActive !== undefined) patch.is_active = dto.isActive;
    if (Object.keys(patch).length > 0) {
      const { error } = await this.supabase.client
        .from('waivers')
        .update(patch)
        .eq('id', waiverId)
        .eq('organizer_id', organizerId);
      if (error) this.fail('update', error);
    }
    if (dto.eventIds) await this.syncEvents(waiverId, currentIds, dto.eventIds);

    await writeAudit(this.supabase, this.logger, {
      organizerId,
      actorUserId: userId,
      action: 'waiver.update',
      entityType: 'waiver',
      entityId: waiverId,
      summary: 'Waiver updated',
      changes: { fields: changed },
    });
    return this.get(organizerId, waiverId);
  }

  /** Switch off instead of deleting: signatures keep pointing at the waiver. */
  async deactivate(organizerId: string, userId: string, waiverId: string) {
    await this.requireWaiver(organizerId, waiverId);
    const { error } = await this.supabase.client
      .from('waivers')
      .update({ is_active: false })
      .eq('id', waiverId)
      .eq('organizer_id', organizerId);
    if (error) this.fail('deactivate', error);
    await writeAudit(this.supabase, this.logger, {
      organizerId,
      actorUserId: userId,
      action: 'waiver.deactivate',
      entityType: 'waiver',
      entityId: waiverId,
      summary: 'Waiver deactivated',
    });
    return this.get(organizerId, waiverId);
  }

  async coverage(organizerId: string, eventId: string) {
    await this.requireEvent(organizerId, eventId);
    const res = await this.supabase.client.rpc('waiver_coverage', {
      p_event: eventId,
    });
    if (res.error) this.fail('coverage', res.error);
    return cast<unknown[]>(res.data ?? []);
  }

  /** Offline (paper or desk) signature recorded by an organiser. Hash and version come from the stored text. */
  async recordOffline(
    organizerId: string,
    userId: string,
    ticketId: string,
    waiverId: string,
    dto: RecordSignatureDto,
  ) {
    const waiver = await this.requireWaiver(organizerId, waiverId);
    const { data: ticketData, error: ticketError } = await this.supabase.client
      .from('tickets')
      .select('id, event_id, participant_id, status')
      .eq('id', ticketId)
      .maybeSingle();
    if (ticketError) this.fail('ticket', ticketError);
    const ticket = cast<{
      id: string;
      event_id: string;
      participant_id: string;
      status: string;
    } | null>(ticketData);
    if (!ticket) throw new NotFoundException('Ticket not found');
    // The ticket belongs to the organiser only through its event.
    const event = await this.requireEvent(organizerId, ticket.event_id);

    if (!waiver.is_active) {
      throw new ConflictException('This waiver is switched off');
    }
    if (!ACTIVE_TICKET.includes(ticket.status)) {
      throw new ConflictException('The ticket is not active');
    }
    if (!(await this.covers(waiver, event.id))) {
      throw new BadRequestException('This waiver does not cover the event');
    }
    const signedAs = dto.signedAs ?? 'participant';
    let text = waiver.body;
    if (signedAs === 'guardian') {
      if (!waiver.has_minor_clause || !waiver.guardian_body) {
        throw new BadRequestException('This waiver has no guardian clause');
      }
      if (!dto.guardianRelation) {
        throw new BadRequestException('Say how the guardian is related');
      }
      text = waiver.guardian_body;
    }
    const merged = mergeWaiverText(text, {
      name: dto.signerName,
      event: event.event_name,
      city: event.city ?? '',
      date: event.start_date ?? '',
    });

    const { data, error } = await this.supabase.client
      .from('waiver_signatures')
      .insert({
        waiver_id: waiverId,
        waiver_version: waiver.version,
        event_id: event.id,
        ticket_id: ticket.id,
        participant_id: ticket.participant_id,
        signed_as: signedAs,
        signer_name: dto.signerName,
        guardian_relation:
          signedAs === 'guardian' ? (dto.guardianRelation ?? null) : null,
        method: 'offline',
        body_sha256: sha256Hex(merged),
        recorded_by: userId,
      })
      .select('id, signed_at')
      .single();
    if (error?.code === '23505') {
      throw new ConflictException('This waiver is already signed');
    }
    if (error) this.fail('record', error);

    if (waiver.is_required) {
      // Keeps the 0023 rule (confirmed tickets need waiver_accepted_at) satisfied.
      const stamp = await this.supabase.client
        .from('tickets')
        .update({ waiver_accepted_at: new Date().toISOString() })
        .eq('id', ticket.id)
        .is('waiver_accepted_at', null);
      if (stamp.error) {
        this.logger.error(`stamp waiver_accepted_at -> ${stamp.error.message}`);
      }
    }
    const signature = cast<{ id: string; signed_at: string }>(data);
    await writeAudit(this.supabase, this.logger, {
      organizerId,
      eventId: event.id,
      actorUserId: userId,
      action: 'waiver.record_signature',
      entityType: 'waiver_signature',
      entityId: signature.id,
      summary: 'Offline waiver signature recorded',
      changes: { waiver_id: waiverId, signed_as: signedAs, method: 'offline' },
    });
    return signature;
  }

  /** Public: the waivers a buyer must read for a published, non-private event. Text only. */
  async publicForEvent(eventId: string) {
    const { data, error } = await this.supabase.client
      .from('events')
      .select('id, organizer_id, visibility, publication_status')
      .eq('id', eventId)
      .maybeSingle();
    if (error) this.fail('public event', error);
    const event = cast<{
      id: string;
      organizer_id: string;
      visibility: string;
      publication_status: string;
    } | null>(data);
    if (
      !event ||
      event.publication_status !== 'published' ||
      event.visibility === 'private'
    ) {
      throw new NotFoundException('Event not found');
    }
    const linked = await this.linkedEventsFor(eventId);
    const scope =
      linked.length > 0
        ? `applies_to_all_events.eq.true,id.in.(${linked.join(',')})`
        : 'applies_to_all_events.eq.true';
    const waivers = await this.supabase.client
      .from('waivers')
      .select(
        'id, name, body, is_required, has_minor_clause, guardian_body, version',
      )
      .eq('organizer_id', event.organizer_id)
      .eq('is_active', true)
      .or(scope)
      .order('name', { ascending: true });
    if (waivers.error) this.fail('public list', waivers.error);
    return waivers.data ?? [];
  }

  private async get(organizerId: string, waiverId: string) {
    const { data, error } = await this.supabase.client
      .from('waivers')
      .select(WAIVER_COLUMNS)
      .eq('id', waiverId)
      .eq('organizer_id', organizerId)
      .maybeSingle();
    if (error) this.fail('get', error);
    if (!data) throw new NotFoundException('Waiver not found');
    return data as unknown as WaiverRow;
  }

  private async requireWaiver(
    organizerId: string,
    waiverId: string,
  ): Promise<WaiverRow> {
    return this.get(organizerId, waiverId);
  }

  private async requireEvent(
    organizerId: string,
    eventId: string,
  ): Promise<EventRow> {
    const { data, error } = await this.supabase.client
      .from('events')
      .select('id, event_name, city, start_date')
      .eq('id', eventId)
      .eq('organizer_id', organizerId)
      .maybeSingle();
    if (error) this.fail('event', error);
    if (!data) throw new NotFoundException('Event not found');
    return cast<EventRow>(data);
  }

  private async covers(waiver: WaiverRow, eventId: string): Promise<boolean> {
    if (waiver.applies_to_all_events) return true;
    return (await this.linkedEvents(waiver.id)).includes(eventId);
  }

  private async linkedEvents(waiverId: string): Promise<string[]> {
    const { data, error } = await this.supabase.client
      .from('waiver_events')
      .select('event_id')
      .eq('waiver_id', waiverId);
    if (error) this.fail('waiver events', error);
    return ((data ?? []) as unknown as { event_id: string }[]).map(
      (r) => r.event_id,
    );
  }

  private async linkedEventsFor(eventId: string): Promise<string[]> {
    const { data, error } = await this.supabase.client
      .from('waiver_events')
      .select('waiver_id')
      .eq('event_id', eventId);
    if (error) this.fail('event waivers', error);
    return ((data ?? []) as unknown as { waiver_id: string }[]).map(
      (r) => r.waiver_id,
    );
  }

  private async syncEvents(
    waiverId: string,
    current: string[],
    wanted: string[],
  ) {
    const add = wanted.filter((id) => !current.includes(id));
    const drop = current.filter((id) => !wanted.includes(id));
    if (add.length > 0) {
      const { error } = await this.supabase.client
        .from('waiver_events')
        .insert(add.map((event_id) => ({ waiver_id: waiverId, event_id })));
      if (error) this.fail('link events', error);
    }
    if (drop.length > 0) {
      const { error } = await this.supabase.client
        .from('waiver_events')
        .delete()
        .eq('waiver_id', waiverId)
        .in('event_id', drop);
      if (error) this.fail('unlink events', error);
    }
  }

  /** Every listed event must be this organiser's; the database trigger would reject it, but later and with a worse message. */
  private async assertEvents(organizerId: string, eventIds: string[]) {
    const { data, error } = await this.supabase.client
      .from('events')
      .select('id')
      .eq('organizer_id', organizerId)
      .in('id', eventIds);
    if (error) this.fail('events', error);
    if ((data ?? []).length !== new Set(eventIds).size) {
      throw new NotFoundException('Event not found');
    }
  }

  private assertScope(allEvents: boolean, eventIds: string[]) {
    if (!allEvents && eventIds.length === 0) {
      throw new BadRequestException('Choose at least one event');
    }
  }

  private assertMinorClause(
    hasMinorClause: boolean,
    guardianBody?: string | null,
  ) {
    if (hasMinorClause && (guardianBody ?? '').trim().length < 20) {
      throw new BadRequestException(
        'A minor clause needs a guardian text of at least 20 characters',
      );
    }
  }

  private fail(action: string, error: DbError): never {
    if (error.code && ['23514', '22P02', '23502'].includes(error.code)) {
      throw new BadRequestException('The waiver details are not valid');
    }
    this.logger.error(`${action} -> ${error.code ?? ''}: ${error.message}`);
    throw new InternalServerErrorException('Could not complete the request');
  }
}
