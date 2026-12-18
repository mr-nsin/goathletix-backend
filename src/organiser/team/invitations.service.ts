import {
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { writeAudit } from '../verification/audit-log';
import type { InviteRole } from './dto/team.dto';
import {
  acceptPath,
  expiryFrom,
  hashToken,
  invitationState,
  isMissingEnumValue,
  isMissingSchema,
  newToken,
  sameEmail,
} from './invitations.logic';
import { maskEmail } from './team.logic';

interface DbError {
  code?: string;
  message: string;
}

export interface InvitationRow {
  id: string;
  organizer_id: string;
  email: string;
  role: string;
  event_ids: string[] | null;
  invited_by: string | null;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

const COLUMNS =
  'id, organizer_id, email, role, event_ids, invited_by, expires_at, accepted_at, revoked_at, created_at';
const COLUMNS_NO_EVENTS =
  'id, organizer_id, email, role, invited_by, expires_at, accepted_at, revoked_at, created_at';

const UNAVAILABLE =
  'Invitations are not switched on yet. The database update for invitations has not been applied. You can still add people who already have a GoAthletix account.';

/**
 * Invitation links for people without an account yet. The token is shown once, to the owner who made
 * it, and only its SHA-256 is stored. No email is sent (no provider exists): the owner copies the link.
 * The table (supabase/pending/20261218000006_roles_invitations.sql) may not exist yet: every method
 * then answers 503 with a plain message, and that is logged once.
 */
@Injectable()
export class InvitationsService {
  private readonly logger = new Logger(InvitationsService.name);
  private warned = false;

  constructor(private readonly supabase: SupabaseService) {}

  async create(
    organizerId: string,
    callerId: string,
    email: string,
    role: InviteRole,
    eventIds: string[] | undefined,
  ) {
    const scope = role === 'check_in' && eventIds?.length ? eventIds : null;
    if (scope) await this.assertEvents(organizerId, scope);

    // One live invitation per address: a new link replaces the old one.
    const stale = await this.supabase.client
      .from('organizer_invitations')
      .update({ revoked_at: new Date().toISOString() })
      .eq('organizer_id', organizerId)
      .eq('email', email)
      .is('accepted_at', null)
      .is('revoked_at', null);
    if (stale.error) this.fail('replace', stale.error);

    const token = newToken();
    const expires = expiryFrom(new Date());
    const row: Record<string, unknown> = {
      organizer_id: organizerId,
      email,
      role,
      token_hash: hashToken(token),
      invited_by: callerId,
      expires_at: expires.toISOString(),
    };
    const result = await this.supabase.client
      .from('organizer_invitations')
      .insert(scope ? { ...row, event_ids: scope } : row)
      .select('id')
      .maybeSingle<{ id: string }>();
    if (result.error && isMissingEnumValue(result.error)) {
      throw new ServiceUnavailableException({
        code: 'ROLE_UNAVAILABLE',
        message:
          'That role is not switched on yet. The database update for roles has not been applied.',
      });
    }
    if (result.error) this.fail('create', result.error);

    await writeAudit(this.supabase, {
      organizerId,
      actorUserId: callerId,
      action: 'team.invitation_create',
      entityType: 'organizer_invitation',
      entityId: result.data?.id ?? null,
      summary: 'Invitation created',
      changes: { role, email: maskEmail(email), eventIds: scope ?? undefined },
    });
    return {
      mode: 'invited' as const,
      id: result.data?.id ?? null,
      email,
      role,
      eventIds: scope,
      expiresAt: expires.toISOString(),
      // Shown once: only the hash is stored. The owner copies this into a message.
      acceptPath: acceptPath(token),
    };
  }

  async listPending(organizerId: string) {
    const now = new Date();
    const read = (columns: string) =>
      this.supabase.client
        .from('organizer_invitations')
        .select(columns)
        .eq('organizer_id', organizerId)
        .is('accepted_at', null)
        .is('revoked_at', null)
        .order('created_at', { ascending: false });
    let { data, error } = await read(COLUMNS);
    if (error && isMissingSchema(error) && !this.isMissingTable(error))
      ({ data, error } = await read(COLUMNS_NO_EVENTS));
    if (error) this.fail('list', error);
    const rows = ((data ?? []) as unknown as InvitationRow[]).filter(
      (r) => invitationState(r, now) === 'pending',
    );
    return {
      data: rows.map((r) => ({
        id: r.id,
        email: r.email,
        role: r.role,
        eventIds: r.event_ids ?? null,
        expiresAt: r.expires_at,
        createdAt: r.created_at,
      })),
      meta: { total: rows.length },
    };
  }

  async revoke(organizerId: string, callerId: string, invitationId: string) {
    const { data, error } = await this.supabase.client
      .from('organizer_invitations')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', invitationId)
      .eq('organizer_id', organizerId)
      .is('accepted_at', null)
      .is('revoked_at', null)
      .select('id, email');
    if (error) this.fail('revoke', error);
    const hit = (data ?? [])[0] as { id: string; email: string } | undefined;
    if (!hit)
      throw new NotFoundException(
        'That invitation was not found, or it was already used or cancelled.',
      );
    await writeAudit(this.supabase, {
      organizerId,
      actorUserId: callerId,
      action: 'team.invitation_revoke',
      entityType: 'organizer_invitation',
      entityId: invitationId,
      summary: 'Invitation cancelled',
      changes: { email: maskEmail(hit.email) },
    });
    return { id: invitationId, revoked: true };
  }

  /** The signed-in person opens the link. The token is single use and the email must match. */
  async accept(
    user: { id: string; email: string | null },
    token: string,
  ): Promise<{ organizerId: string; role: string }> {
    const { data, error } = await this.supabase.client
      .from('organizer_invitations')
      .select(COLUMNS)
      .eq('token_hash', hashToken(token))
      .maybeSingle<InvitationRow>();
    if (error) this.fail('lookup', error);
    if (!data)
      throw new NotFoundException(
        'This invitation link is not valid. Ask the organiser for a new one.',
      );

    const state = invitationState(data, new Date());
    if (state === 'revoked')
      throw new GoneException(
        'This invitation was cancelled. Ask the organiser for a new one.',
      );
    if (state === 'accepted')
      throw new ConflictException(
        'This invitation has already been used. Each link works once.',
      );
    if (state === 'expired')
      throw new GoneException(
        'This invitation has expired. Ask the organiser for a new one.',
      );
    if (!sameEmail(user.email, data.email))
      throw new ForbiddenException(
        `This invitation was sent to ${maskEmail(data.email)}. Sign in with that email address to accept it.`,
      );

    const current = await this.supabase.client
      .from('organizer_members')
      .select('role, status')
      .eq('organizer_id', data.organizer_id)
      .eq('user_id', user.id)
      .maybeSingle<{ role: string; status: string }>();
    if (current.error) this.fail('membership', current.error);
    if (current.data?.status === 'active')
      throw new ConflictException('You are already on this team.');

    // Claim first, so two clicks cannot both succeed.
    const claim = await this.supabase.client
      .from('organizer_invitations')
      .update({ accepted_at: new Date().toISOString() })
      .eq('id', data.id)
      .is('accepted_at', null)
      .is('revoked_at', null)
      .select('id');
    if (claim.error) this.fail('claim', claim.error);
    if (!(claim.data ?? []).length)
      throw new ConflictException(
        'This invitation has already been used. Each link works once.',
      );

    const scope = data.role === 'check_in' ? (data.event_ids ?? null) : null;
    const write = await this.writeMembership(
      data.organizer_id,
      user.id,
      data.role,
      scope,
      Boolean(current.data),
    );
    if (write) {
      await this.supabase.client
        .from('organizer_invitations')
        .update({ accepted_at: null })
        .eq('id', data.id);
      if (isMissingEnumValue(write))
        throw new ServiceUnavailableException(
          'That role is not switched on yet. Ask the organiser to try again later.',
        );
      this.fail('membership write', write);
    }

    await writeAudit(this.supabase, {
      organizerId: data.organizer_id,
      actorUserId: user.id,
      action: 'team.invitation_accept',
      entityType: 'organizer_member',
      entityId: user.id,
      summary: 'Invitation accepted',
      changes: { role: data.role, eventIds: scope ?? undefined },
    });
    return { organizerId: data.organizer_id, role: data.role };
  }

  /* ---------------------------------------------------------------- */

  private async writeMembership(
    organizerId: string,
    userId: string,
    role: string,
    eventIds: string[] | null,
    exists: boolean,
  ): Promise<DbError | null> {
    const client = this.supabase.client;
    const base = { role, status: 'active' };
    const attempt = async (withScope: boolean) => {
      const body = withScope ? { ...base, event_ids: eventIds } : base;
      return exists
        ? await client
            .from('organizer_members')
            .update(body)
            .eq('organizer_id', organizerId)
            .eq('user_id', userId)
        : await client
            .from('organizer_members')
            .insert({ organizer_id: organizerId, user_id: userId, ...body });
    };
    let { error } = await attempt(eventIds !== null);
    if (error && eventIds !== null && isMissingSchema(error)) {
      // event_ids column not there yet: the member is added without the event limit.
      this.logger.warn(
        'organizer_members.event_ids missing: apply supabase/pending/20261218000006_roles_invitations.sql',
      );
      ({ error } = await attempt(false));
    }
    return error;
  }

  private async assertEvents(organizerId: string, eventIds: string[]) {
    const { data, error } = await this.supabase.client
      .from('events')
      .select('id')
      .eq('organizer_id', organizerId)
      .in('id', eventIds);
    if (error) this.fail('events', error);
    if ((data ?? []).length !== new Set(eventIds).size)
      throw new NotFoundException(
        'One of those events is not one of this organiser’s events.',
      );
  }

  private isMissingTable(error: DbError) {
    return (
      ['42P01', 'PGRST205'].includes(error.code ?? '') ||
      /relation .* does not exist|Could not find the table/i.test(error.message)
    );
  }

  private fail(what: string, error: DbError): never {
    if (this.isMissingTable(error)) {
      if (!this.warned) {
        this.warned = true;
        this.logger.warn(
          'organizer_invitations missing: apply supabase/pending/20261218000006_roles_invitations.sql. Invitations answer 503 until then.',
        );
      }
      throw new ServiceUnavailableException({
        code: 'INVITATIONS_UNAVAILABLE',
        message: UNAVAILABLE,
      });
    }
    this.logger.error(
      `invitations ${what} -> ${error.code ?? ''} ${error.message}`,
    );
    throw new InternalServerErrorException('Could not complete the request');
  }
}
