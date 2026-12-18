import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { writeAudit } from '../verification/audit-log';
import type { InviteMemberDto, UpdateMemberDto } from './dto/team.dto';
import { InvitationsService } from './invitations.service';
import { isMissingEnumValue, isMissingSchema } from './invitations.logic';
import { maskEmail, removesOwner } from './team.logic';

/** auth.admin has no lookup by email; this many pages of 1000 users are scanned (see the report). */
const LOOKUP_PAGES = 10;

interface DbError {
  code?: string;
  message: string;
}
interface MemberRow {
  user_id: string;
  role: string;
  status: string;
  created_at: string;
  updated_at: string;
  event_ids?: string[] | null;
  profiles: { full_name: string | null } | null;
}

const ROLE_UNAVAILABLE = {
  code: 'ROLE_UNAVAILABLE',
  message:
    'That role is not switched on yet. The database update for roles has not been applied.',
};
const SCOPE_UNAVAILABLE = {
  code: 'EVENT_LIMIT_UNAVAILABLE',
  message:
    'Limiting check-in to chosen events is not switched on yet. The database update has not been applied.',
};

/**
 * The organiser team (organizer_members, migration 0013). Any manager may read it; only an active
 * owner may invite, change a role or deactivate. Emails are masked for everyone but owners. The last
 * active owner can never be demoted or removed. memberId is the member's user id (the table has a
 * composite key).
 */
@Injectable()
export class TeamService {
  private readonly logger = new Logger(TeamService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly invitations: InvitationsService,
  ) {}

  async list(organizerId: string, callerId: string) {
    const isOwner = (await this.callerRole(organizerId, callerId)) === 'owner';
    const read = (columns: string) =>
      this.supabase.client
        .from('organizer_members')
        .select(columns)
        .eq('organizer_id', organizerId)
        .order('created_at', { ascending: true });
    const base = 'user_id, role, status, created_at, updated_at';
    let { data, error } = await read(`${base}, event_ids, profiles(full_name)`);
    // event_ids arrives with the pending SQL; until then read without it.
    if (error && isMissingSchema(error))
      ({ data, error } = await read(`${base}, profiles(full_name)`));
    if (error) this.fail('list', error);
    const rows = (data ?? []) as unknown as MemberRow[];
    const members = await Promise.all(
      rows.map(async (m) => {
        const email = await this.emailOf(m.user_id);
        return {
          id: m.user_id,
          role: m.role,
          status: m.status,
          eventIds: m.role === 'check_in' ? (m.event_ids ?? null) : null,
          name: m.profiles?.full_name ?? null,
          email: isOwner ? email : maskEmail(email),
          createdAt: m.created_at,
          updatedAt: m.updated_at,
          isYou: m.user_id === callerId,
        };
      }),
    );
    return {
      data: members,
      meta: { total: members.length, canManage: isOwner },
    };
  }

  async invite(organizerId: string, callerId: string, dto: InviteMemberDto) {
    await this.requireOwner(organizerId, callerId);
    const email = dto.email.trim().toLowerCase();
    const method = dto.method ?? 'auto';

    // A link needs no account lookup: the person signs up or signs in, then accepts it.
    if (method === 'link')
      return this.invitations.create(
        organizerId,
        callerId,
        email,
        dto.role,
        dto.eventIds,
      );

    const userId = await this.findUserByEmail(email);
    if (!userId) {
      if (method === 'direct')
        throw new UnprocessableEntityException({
          code: 'INVITEE_HAS_NO_ACCOUNT',
          message:
            'That person has no GoAthletix account yet. Ask them to sign up first, then invite them.',
        });
      return this.invitations.create(
        organizerId,
        callerId,
        email,
        dto.role,
        dto.eventIds,
      );
    }
    const existing = await this.member(organizerId, userId);
    if (existing && ['active', 'pending'].includes(existing.status))
      throw new ConflictException('That person is already on the team');

    const scope =
      dto.role === 'check_in' && dto.eventIds?.length ? dto.eventIds : null;
    const client = this.supabase.client;
    const body = {
      role: dto.role,
      status: 'active',
      ...(scope ? { event_ids: scope } : {}),
    };
    const write = existing
      ? await client
          .from('organizer_members')
          .update(body)
          .eq('organizer_id', organizerId)
          .eq('user_id', userId)
      : await client
          .from('organizer_members')
          .insert({ organizer_id: organizerId, user_id: userId, ...body });
    if (write.error) {
      if (isMissingEnumValue(write.error))
        throw new ServiceUnavailableException(ROLE_UNAVAILABLE);
      if (scope && isMissingSchema(write.error))
        throw new ServiceUnavailableException(SCOPE_UNAVAILABLE);
      this.fail('invite', write.error);
    }

    await writeAudit(this.supabase, {
      organizerId,
      actorUserId: callerId,
      action: 'team.invite',
      entityType: 'organizer_member',
      entityId: userId,
      summary: 'Team member added',
      changes: { role: dto.role, status: 'active', email: maskEmail(email) },
    });
    return {
      mode: 'added' as const,
      id: userId,
      role: dto.role,
      status: 'active',
    };
  }

  listInvitations(organizerId: string) {
    return this.invitations.listPending(organizerId);
  }

  async revokeInvitation(
    organizerId: string,
    callerId: string,
    invitationId: string,
  ) {
    await this.requireOwner(organizerId, callerId);
    return this.invitations.revoke(organizerId, callerId, invitationId);
  }

  async update(
    organizerId: string,
    callerId: string,
    memberId: string,
    dto: UpdateMemberDto,
  ) {
    await this.requireOwner(organizerId, callerId);
    if (!dto.role && !dto.status && dto.eventIds === undefined)
      throw new BadRequestException('Nothing to change');
    const current = await this.member(organizerId, memberId);
    if (!current) throw new NotFoundException('Team member not found');
    if (await this.isLastActiveOwner(organizerId, current, dto))
      throw new ConflictException({
        code: 'LAST_OWNER',
        message: 'The last active owner cannot be demoted or removed',
      });

    const nextRole = dto.role ?? current.role;
    const patch: Record<string, unknown> = {
      ...(dto.role ? { role: dto.role } : {}),
      ...(dto.status ? { status: dto.status } : {}),
    };
    // The event limit only means something for check_in; leaving that role clears it.
    const scopeChange: string[] | null | undefined =
      nextRole !== 'check_in'
        ? current.role === 'check_in'
          ? null
          : undefined
        : dto.eventIds === undefined
          ? undefined
          : dto.eventIds.length
            ? dto.eventIds
            : null;
    const requestedScope =
      dto.eventIds !== undefined && nextRole === 'check_in';
    const write = (body: Record<string, unknown>) =>
      this.supabase.client
        .from('organizer_members')
        .update(body)
        .eq('organizer_id', organizerId)
        .eq('user_id', memberId);
    let { error } = await write(
      scopeChange === undefined ? patch : { ...patch, event_ids: scopeChange },
    );
    if (error && scopeChange !== undefined && isMissingSchema(error)) {
      if (requestedScope && scopeChange !== null)
        throw new ServiceUnavailableException(SCOPE_UNAVAILABLE);
      // Nothing to clear when the column does not exist: write the rest.
      ({ error } = Object.keys(patch).length
        ? await write(patch)
        : { error: null });
    }
    if (error) {
      if (isMissingEnumValue(error))
        throw new ServiceUnavailableException(ROLE_UNAVAILABLE);
      this.fail('update', error);
    }
    await writeAudit(this.supabase, {
      organizerId,
      actorUserId: callerId,
      action: 'team.update',
      entityType: 'organizer_member',
      entityId: memberId,
      summary: 'Team member changed',
      changes: {
        role: dto.role ? { from: current.role, to: dto.role } : undefined,
        status: dto.status
          ? { from: current.status, to: dto.status }
          : undefined,
        eventIds: scopeChange !== undefined ? (scopeChange ?? []) : undefined,
      },
    });
    return {
      id: memberId,
      role: dto.role ?? current.role,
      status: dto.status ?? current.status,
    };
  }

  /** DELETE is a deactivation (status removed), never a row delete. */
  async deactivate(organizerId: string, callerId: string, memberId: string) {
    const out = await this.update(organizerId, callerId, memberId, {
      status: 'removed',
    });
    return out;
  }

  /* ---------------------------------------------------------------- */

  /**
   * removesOwner() already checks the target row; this is the live count, so two owners cannot demote
   * each other at once and leave none.
   */
  private async isLastActiveOwner(
    organizerId: string,
    current: { role: string; status: string },
    dto: UpdateMemberDto,
  ): Promise<boolean> {
    if (!removesOwner(current, dto)) return false;
    const { data, error } = await this.supabase.client
      .from('organizer_members')
      .select('user_id')
      .eq('organizer_id', organizerId)
      .eq('role', 'owner')
      .eq('status', 'active');
    if (error) this.fail('owner count', error);
    return (data ?? []).length <= 1;
  }

  private async callerRole(
    organizerId: string,
    userId: string,
  ): Promise<string | null> {
    const m = await this.member(organizerId, userId);
    return m && m.status === 'active' ? m.role : null;
  }

  private async requireOwner(organizerId: string, userId: string) {
    if ((await this.callerRole(organizerId, userId)) !== 'owner')
      throw new ForbiddenException('Only an owner can manage the team');
  }

  private async member(organizerId: string, userId: string) {
    const { data, error } = await this.supabase.client
      .from('organizer_members')
      .select('role, status')
      .eq('organizer_id', organizerId)
      .eq('user_id', userId)
      .maybeSingle<{ role: string; status: string }>();
    if (error) this.fail('member lookup', error);
    return data;
  }

  private async emailOf(userId: string): Promise<string | null> {
    try {
      const { data } =
        await this.supabase.client.auth.admin.getUserById(userId);
      return data?.user?.email ?? null;
    } catch {
      return null;
    }
  }

  private async findUserByEmail(email: string): Promise<string | null> {
    for (let page = 1; page <= LOOKUP_PAGES; page++) {
      const { data, error } = await this.supabase.client.auth.admin.listUsers({
        page,
        perPage: 1000,
      });
      if (error) this.fail('user lookup', error);
      const users = data?.users ?? [];
      const hit = users.find((u) => u.email?.toLowerCase() === email);
      if (hit) return hit.id;
      if (users.length < 1000) break;
    }
    return null;
  }

  private fail(what: string, error: DbError): never {
    this.logger.error(`team ${what} -> ${error.code ?? ''} ${error.message}`);
    throw new InternalServerErrorException('Could not complete the request');
  }
}
