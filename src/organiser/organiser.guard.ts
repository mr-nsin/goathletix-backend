import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { SupabaseService } from '../supabase.service';
import type { AuthenticatedRequest } from '../auth/supabase-auth.guard';

const MANAGER_ROLES = ['owner', 'admin'];

/**
 * Allows a request only when the signed-in user is an active owner or admin of the organiser named
 * in the route (`:organizerId`). Use after SupabaseAuthGuard. The backend talks to the database with the
 * service key, so this check is the only thing standing between a user and another organiser's data.
 */
@Injectable()
export class OrganiserManagerGuard implements CanActivate {
  private readonly logger = new Logger(OrganiserManagerGuard.name);

  constructor(private readonly supabase: SupabaseService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<AuthenticatedRequest & { params: Record<string, string> }>();
    const userId = request.user?.id;
    const organizerId = request.params?.organizerId;
    if (!userId || !organizerId) {
      throw new ForbiddenException('Not allowed');
    }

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
    if (!data || !MANAGER_ROLES.includes(data.role)) {
      throw new ForbiddenException('Not allowed');
    }
    return true;
  }
}
