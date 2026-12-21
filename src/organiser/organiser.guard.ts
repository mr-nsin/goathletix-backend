import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SupabaseService } from '../supabase.service';
import type { AuthenticatedRequest } from '../auth/supabase-auth.guard';
import {
  denialMessage,
  normaliseRole,
  PERMISSION_KEY,
  roleHas,
  type OrganiserRole,
  type Permission,
} from './permissions';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Routes without @RequirePermission keep the original rule: owner or admin only. */
const LEGACY_MANAGER_ROLES: OrganiserRole[] = ['owner', 'admin'];

export interface OrganiserMembership {
  role: OrganiserRole;
  /** check_in members only: the events they may check in. null means every event. */
  eventIds: string[] | null;
}
export type OrganiserRequest = AuthenticatedRequest & {
  params: Record<string, string>;
  organiserMember?: OrganiserMembership;
};

/**
 * Allows a request only when the signed-in user is an active member of the organiser named in the
 * route (`:organizerId`) whose role holds the permission the route asks for with @RequirePermission().
 * A route with no decorator is owner/admin only, exactly as before. Use after SupabaseAuthGuard. The
 * backend talks to the database with the service key, so this check is the only thing standing between
 * a user and another organiser's data.
 */
@Injectable()
export class OrganiserManagerGuard implements CanActivate {
  private readonly logger = new Logger(OrganiserManagerGuard.name);
  private warnedEventIds = false;

  constructor(
    private readonly supabase: SupabaseService,
    @Optional() private readonly reflector?: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<OrganiserRequest>();
    const userId = request.user?.id;
    const organizerId = request.params?.organizerId;
    if (!userId || !organizerId) {
      throw new ForbiddenException('Not allowed');
    }

    // A malformed id can never name an organiser: answer 404 without a Postgres round trip.
    if (!UUID_RE.test(organizerId)) throw new NotFoundException('Not found');

    const required = this.required(context);

    const { data, error } = await this.supabase.client
      .from('organizer_members')
      .select('role')
      .eq('organizer_id', organizerId)
      .eq('user_id', userId)
      .eq('status', 'active')
      .maybeSingle<{ role: string }>();
    if (error) {
      this.logger.error(`membership lookup -> ${error.message}`);
      throw new InternalServerErrorException('Could not check access');
    }
    const role = normaliseRole(data?.role);
    if (!data || !role) throw new ForbiddenException('Not allowed');

    if (!required) {
      if (!LEGACY_MANAGER_ROLES.includes(role))
        throw new ForbiddenException('Not allowed');
      request.organiserMember = { role, eventIds: null };
      return true;
    }

    if (!roleHas(role, required))
      throw new ForbiddenException(denialMessage(role, required));

    let eventIds: string[] | null = null;
    if (role === 'check_in') {
      eventIds = await this.checkInEvents(organizerId, userId);
      if (
        eventIds &&
        required.startsWith('checkin.') &&
        !eventIds.includes(request.params?.eventId ?? '')
      ) {
        throw new ForbiddenException(
          'You can check people in only for the events an owner chose for you.',
        );
      }
    }
    request.organiserMember = { role, eventIds };
    return true;
  }

  private required(context: ExecutionContext): Permission | undefined {
    if (!this.reflector || typeof context.getHandler !== 'function')
      return undefined;
    return this.reflector.getAllAndOverride<Permission | undefined>(
      PERMISSION_KEY,
      [context.getHandler(), context.getClass()],
    );
  }

  /**
   * organizer_members.event_ids (pending SQL 20261218000006) limits a check-in member to some events.
   * When the column is not there yet every event is allowed, and that is logged once.
   */
  private async checkInEvents(
    organizerId: string,
    userId: string,
  ): Promise<string[] | null> {
    const { data, error } = await this.supabase.client
      .from('organizer_members')
      .select('event_ids')
      .eq('organizer_id', organizerId)
      .eq('user_id', userId)
      .maybeSingle<{ event_ids: string[] | null }>();
    if (error) {
      if (!this.warnedEventIds) {
        this.warnedEventIds = true;
        this.logger.warn(
          `organizer_members.event_ids unavailable (${error.code ?? 'error'}): apply supabase/pending/20261218000006_roles_invitations.sql; check-in access is not limited to chosen events until then`,
        );
      }
      return null;
    }
    const ids = data?.event_ids;
    return Array.isArray(ids) && ids.length > 0 ? ids : null;
  }
}
