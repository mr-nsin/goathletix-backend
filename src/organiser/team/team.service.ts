import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { writeAudit } from '../verification/audit-log';
import type { InviteMemberDto, UpdateMemberDto } from './dto/team.dto';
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
  profiles: { full_name: string | null } | null;
}

/**
 * The organiser team (organizer_members, migration 0013). Any manager may read it; only an active
 * owner may invite, change a role or deactivate. Emails are masked for everyone but owners. The last
 * active owner can never be demoted or removed. memberId is the member's user id (the table has a
 * composite key).
 */
@Injectable()
export class TeamService {
  private readonly logger = new Logger(TeamService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async list(organizerId: string, callerId: string) {
    const isOwner = (await this.callerRole(organizerId, callerId)) === 'owner';
    const { data, error } = await this.supabase.client
      .from('organizer_members')
      .select(
        'user_id, role, status, created_at, updated_at, profiles(full_name)',
      )
      .eq('organizer_id', organizerId)
      .order('created_at', { ascending: true });
    if (error) this.fail('list', error);
    const rows = (data ?? []) as unknown as MemberRow[];
    const members = await Promise.all(
      rows.map(async (m) => {
        const email = await this.emailOf(m.user_id);
        return {
          id: m.user_id,
          role: m.role,
          status: m.status,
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
    const userId = await this.findUserByEmail(email);
    if (!userId) {
      // No invitations table exists yet (see supabase/pending), so there is nowhere to hold the invite.
      throw new UnprocessableEntityException({
        code: 'INVITEE_HAS_NO_ACCOUNT',
        message:
          'That person has no GoAthletix account yet. Ask them to sign up first, then invite them.',
      });
    }
    const existing = await this.member(organizerId, userId);
    if (existing && ['active', 'pending'].includes(existing.status))
      throw new ConflictException('That person is already on the team');

    const client = this.supabase.client;
    const write = existing
      ? await client
          .from('organizer_members')
          .update({ role: dto.role, status: 'active' })
          .eq('organizer_id', organizerId)
          .eq('user_id', userId)
      : await client.from('organizer_members').insert({
          organizer_id: organizerId,
          user_id: userId,
          role: dto.role,
          status: 'active',
        });
    if (write.error) this.fail('invite', write.error);

    await writeAudit(this.supabase, {
      organizerId,
      actorUserId: callerId,
      action: 'team.invite',
      entityType: 'organizer_member',
      entityId: userId,
      summary: 'Team member added',
      changes: { role: dto.role, status: 'active', email: maskEmail(email) },
    });
    return { id: userId, role: dto.role, status: 'active' };
  }

  async update(
    organizerId: string,
    callerId: string,
    memberId: string,
    dto: UpdateMemberDto,
  ) {
    await this.requireOwner(organizerId, callerId);
    if (!dto.role && !dto.status)
      throw new BadRequestException('Nothing to change');
    const current = await this.member(organizerId, memberId);
    if (!current) throw new NotFoundException('Team member not found');
    if (await this.isLastActiveOwner(organizerId, current, dto))
      throw new ConflictException({
        code: 'LAST_OWNER',
        message: 'The last active owner cannot be demoted or removed',
      });

    const patch = {
      ...(dto.role ? { role: dto.role } : {}),
      ...(dto.status ? { status: dto.status } : {}),
    };
    const { error } = await this.supabase.client
      .from('organizer_members')
      .update(patch)
      .eq('organizer_id', organizerId)
      .eq('user_id', memberId);
    if (error) this.fail('update', error);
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
