import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  changesClosed,
  FIELD_LOCKED,
  lockedFields,
} from '../../registrations/changes-window';
import { SupabaseService } from '../../supabase.service';
import { parseGuestToken } from '../registrations-admin/guest-tickets.service';
import { assertEvent, failWith, isMissing } from '../growth/growth.shared';
import { writeAudit } from '../verification/audit-log';
import { AddTeamMemberDto, UpdateTeamMemberDto } from './competitions.dto';

const MEMBER_COLUMNS =
  'id, event_id, ticket_id, member_name, age, gender, bib, position, created_at';

export interface TicketRow {
  id: string;
  event_id: string;
  buyer_id: string | null;
  team_name: string | null;
  team_size: number | null;
  team_size_max: number | null;
  status: string;
}

/**
 * Roster of team members for a team ticket. The captain's ticket carries team_name/team_size (WP9);
 * this service holds the actual people. Participant-facing endpoints are gated by `buyer_id` being
 * the signed-in user; organiser-side listing is gated by the event belonging to the organiser.
 */
@Injectable()
export class TeamMembersService {
  private readonly logger = new Logger(TeamMembersService.name);

  constructor(private readonly supabase: SupabaseService) {}

  // --- Participant side ------------------------------------------------

  async listForOwner(userId: string, ticketId: string) {
    const ticket = await this.requireOwnedTeamTicket(userId, ticketId);
    const rows = await this.rows(ticket.id);
    return { data: rows, ticket };
  }

  async add(userId: string, ticketId: string, dto: AddTeamMemberDto) {
    const ticket = await this.requireOwnedTeamTicket(userId, ticketId);
    await this.assertOpen(ticket.event_id);
    return this.insert(ticket, dto);
  }

  private async insert(ticket: TicketRow, dto: AddTeamMemberDto) {
    const existing = await this.rows(ticket.id);
    const limit = ticket.team_size_max ?? ticket.team_size ?? 0;
    if (limit > 0 && existing.length >= limit)
      throw new ConflictException('Team is already full');
    if (
      existing.some(
        (m) =>
          m.member_name.trim().toLowerCase() ===
          dto.memberName.trim().toLowerCase(),
      )
    )
      throw new ConflictException('That person is already on this team');
    const { data, error } = await this.supabase.client
      .from('team_members')
      .insert({
        event_id: ticket.event_id,
        ticket_id: ticket.id,
        member_name: dto.memberName.trim(),
        age: dto.age ?? null,
        gender: dto.gender ?? null,
        bib: dto.bib ?? null,
        position: dto.position ?? null,
      })
      .select(MEMBER_COLUMNS)
      .single();
    if (error) failWith(this.logger, 'add a team member', error);
    return data;
  }

  async remove(userId: string, ticketId: string, memberId: string) {
    const ticket = await this.requireOwnedTeamTicket(userId, ticketId);
    await this.assertOpen(ticket.event_id);
    return this.delete(ticket.id, memberId);
  }

  private async delete(ticketId: string, memberId: string) {
    const { data, error } = await this.supabase.client
      .from('team_members')
      .delete()
      .eq('id', memberId)
      .eq('ticket_id', ticketId)
      .select('id');
    if (error) failWith(this.logger, 'remove the team member', error);
    if (((data ?? []) as unknown[]).length === 0)
      throw new NotFoundException('Team member not found');
    return { id: memberId, deleted: true };
  }

  // --- Ticket link (no account) ----------------------------------------
  // Holding the private ticket link is the proof, as for the other guest changes.

  async listByToken(rawToken: string) {
    const ticket = await this.teamTicketByToken(rawToken);
    return {
      data: await this.rows(ticket.id),
      ticket: {
        team_name: ticket.team_name,
        team_size: ticket.team_size,
        team_size_max: ticket.team_size_max,
      },
    };
  }

  async addByToken(rawToken: string, dto: AddTeamMemberDto) {
    const ticket = await this.teamTicketByToken(rawToken);
    await this.assertOpen(ticket.event_id);
    return this.insert(ticket, dto);
  }

  async removeByToken(rawToken: string, memberId: string) {
    const ticket = await this.teamTicketByToken(rawToken);
    await this.assertOpen(ticket.event_id);
    return this.delete(ticket.id, memberId);
  }

  private async assertOpen(eventId: string) {
    if (
      (await lockedFields(this.supabase.client, eventId)).includes(
        'team_members',
      )
    )
      throw new ConflictException(FIELD_LOCKED);
    if (await changesClosed(this.supabase.client, eventId))
      throw new ConflictException(
        'The last day for changes to entries has passed',
      );
  }

  private async teamTicketByToken(rawToken: string): Promise<TicketRow> {
    const token = parseGuestToken(rawToken);
    if (!token) throw new NotFoundException('Ticket not found');
    const { data, error } = await this.supabase.client
      .from('tickets')
      .select(
        'id, event_id, buyer_id, team_name, team_size, team_size_max, status',
      )
      .eq('qr_token', token)
      .maybeSingle<TicketRow>();
    if (error) failWith(this.logger, 'look up the ticket', error);
    if (!data) throw new NotFoundException('Ticket not found');
    return this.teamOnly(data);
  }

  private teamOnly(data: TicketRow): TicketRow {
    const max = data.team_size_max ?? data.team_size ?? 0;
    if (!data.team_name || max <= 1)
      throw new ForbiddenException('Not a team ticket');
    if (data.status === 'cancelled' || data.status === 'refunded')
      throw new BadRequestException('Ticket is cancelled');
    return data;
  }

  // --- Organiser side --------------------------------------------------

  async listForOrganiser(organizerId: string, eventId: string) {
    await assertEvent(this.supabase, this.logger, organizerId, eventId);
    const { data: tickets, error: ticketsError } = await this.supabase.client
      .from('tickets')
      .select('id, team_name, team_size, team_size_max, attendee_name')
      .eq('event_id', eventId)
      .not('team_name', 'is', null);
    if (ticketsError) {
      if (isMissing(ticketsError)) return { data: [], setup_needed: true };
      failWith(this.logger, 'load team tickets', ticketsError);
    }
    const captains = (tickets ?? []) as Array<{
      id: string;
      team_name: string | null;
      team_size: number | null;
      team_size_max: number | null;
      attendee_name: string | null;
    }>;
    if (captains.length === 0) return { data: [], setup_needed: false };
    const ticketIds = captains.map((t) => t.id);
    const { data: members, error: membersError } = await this.supabase.client
      .from('team_members')
      .select(MEMBER_COLUMNS)
      .in('ticket_id', ticketIds);
    if (membersError) {
      if (isMissing(membersError)) return { data: [], setup_needed: true };
      failWith(this.logger, 'load team members', membersError);
    }
    const byTicket = new Map<string, unknown[]>();
    for (const m of (members ?? []) as Array<{ ticket_id: string }>) {
      (byTicket.get(m.ticket_id) ??
        byTicket.set(m.ticket_id, []).get(m.ticket_id))!.push(m);
    }
    return {
      data: captains.map((t) => ({
        ticket_id: t.id,
        captain_name: t.attendee_name,
        team_name: t.team_name,
        team_size: t.team_size,
        team_size_max: t.team_size_max,
        members: byTicket.get(t.id) ?? [],
      })),
      setup_needed: false,
    };
  }

  /** Organiser correction of one roster entry on their own event. */
  async updateForOrganiser(
    organizerId: string,
    userId: string,
    eventId: string,
    memberId: string,
    dto: UpdateTeamMemberDto,
  ) {
    await assertEvent(this.supabase, this.logger, organizerId, eventId);
    const patch: Record<string, string | number | null> = {};
    if (dto.memberName !== undefined) patch.member_name = dto.memberName.trim();
    if (dto.age !== undefined) patch.age = dto.age;
    if (dto.gender !== undefined) patch.gender = dto.gender?.trim() || null;
    if (dto.bib !== undefined) patch.bib = dto.bib?.trim() || null;
    if (dto.position !== undefined)
      patch.position = dto.position?.trim() || null;
    const fields = Object.keys(patch);
    if (fields.length === 0) throw new BadRequestException('Nothing to change');

    const { data: member, error: readError } = await this.supabase.client
      .from('team_members')
      .select('ticket_id')
      .eq('id', memberId)
      .eq('event_id', eventId)
      .maybeSingle<{ ticket_id: string }>();
    if (readError) failWith(this.logger, 'load the team member', readError);
    if (!member) throw new NotFoundException('Team member not found');
    if (dto.memberName !== undefined) {
      const name = dto.memberName.trim().toLowerCase();
      const others = await this.rows(member.ticket_id);
      if (
        others.some(
          (m) =>
            m.id !== memberId && m.member_name.trim().toLowerCase() === name,
        )
      )
        throw new ConflictException('That person is already on this team');
    }

    const { data, error } = await this.supabase.client
      .from('team_members')
      .update(patch)
      .eq('id', memberId)
      .eq('event_id', eventId)
      .select(MEMBER_COLUMNS);
    if (error) {
      if (error.code === '23505')
        throw new ConflictException('That person is already on this team');
      failWith(this.logger, 'save the team member', error);
    }
    const saved = (data ?? []) as unknown[];
    if (saved.length === 0)
      throw new NotFoundException('Team member not found');
    await writeAudit(this.supabase, {
      organizerId,
      eventId,
      actorUserId: userId,
      action: 'team_member.update',
      entityType: 'team_member',
      entityId: memberId,
      summary: 'Edited one team member',
      changes: { fields },
    });
    return saved[0];
  }

  private async rows(ticketId: string) {
    const { data, error } = await this.supabase.client
      .from('team_members')
      .select(MEMBER_COLUMNS)
      .eq('ticket_id', ticketId)
      .order('created_at', { ascending: true });
    if (error) {
      if (isMissing(error)) return [];
      failWith(this.logger, 'load team members', error);
    }
    return (data ?? []) as Array<{
      id: string;
      member_name: string;
      ticket_id: string;
    }> as unknown as Array<{
      id: string;
      member_name: string;
      ticket_id: string;
    }>;
  }

  private async requireOwnedTeamTicket(
    userId: string,
    ticketId: string,
  ): Promise<TicketRow> {
    const { data, error } = await this.supabase.client
      .from('tickets')
      .select(
        'id, event_id, buyer_id, team_name, team_size, team_size_max, status',
      )
      .eq('id', ticketId)
      .maybeSingle<TicketRow>();
    if (error) failWith(this.logger, 'look up the ticket', error);
    if (!data) throw new NotFoundException('Ticket not found');
    if (data.buyer_id !== userId)
      throw new ForbiddenException('Not your ticket');
    return this.teamOnly(data);
  }
}
