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
import type { AuthenticatedRequest } from '../auth/supabase-auth.guard';
import { SupabaseService } from '../supabase.service';
import {
  normaliseSellerRole,
  SELLER_PERMISSION_KEY,
  sellerDenialMessage,
  sellerRoleHas,
  type SellerPermission,
  type SellerRole,
} from './seller.permissions';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface SellerMembership {
  role: SellerRole;
  sellerStatus: string;
}
export type SellerRequest = AuthenticatedRequest & {
  params: Record<string, string>;
  sellerMember?: SellerMembership;
};

/**
 * Allows a request only when the signed-in user owns the seller named in the route (`:sellerId`) or is
 * an active seller_members row of it, and the role holds the permission the route names. A user who
 * has no link to that seller gets 404, the same answer as for an id that does not exist, so ids cannot
 * be probed. The backend reaches the database with the service key (which also bypasses the product and
 * seller guard triggers), so this check and the services' own scoping are the only protection.
 * Use after SupabaseAuthGuard.
 */
@Injectable()
export class SellerManagerGuard implements CanActivate {
  private readonly logger = new Logger(SellerManagerGuard.name);

  constructor(
    private readonly supabase: SupabaseService,
    @Optional() private readonly reflector?: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<SellerRequest>();
    const userId = request.user?.id;
    const sellerId = request.params?.sellerId;
    if (!userId || !sellerId) throw new ForbiddenException('Not allowed');
    if (!UUID_RE.test(sellerId)) throw new NotFoundException('Not found');

    const { data: seller, error } = await this.supabase.client
      .from('sellers')
      .select('id, owner_id, status')
      .eq('id', sellerId)
      .maybeSingle<{ id: string; owner_id: string; status: string }>();
    if (error) {
      this.logger.error(`seller lookup -> ${error.code ?? 'error'}`);
      throw new InternalServerErrorException('Could not check access');
    }
    if (!seller) throw new NotFoundException('Not found');

    let role: SellerRole | null = null;
    if (seller.owner_id === userId) role = 'owner';
    else {
      const { data: member, error: memberError } = await this.supabase.client
        .from('seller_members')
        .select('role')
        .eq('seller_id', sellerId)
        .eq('user_id', userId)
        .eq('status', 'active')
        .maybeSingle<{ role: string }>();
      if (memberError) {
        this.logger.error(
          `membership lookup -> ${memberError.code ?? 'error'}`,
        );
        throw new InternalServerErrorException('Could not check access');
      }
      role = normaliseSellerRole(member?.role);
    }
    if (!role) throw new NotFoundException('Not found');

    const required = this.required(context);
    // A route without a permission is owner-only: a forgotten decorator never opens a route up.
    if (!required) {
      if (role !== 'owner') throw new ForbiddenException('Not allowed');
    } else if (!sellerRoleHas(role, required)) {
      throw new ForbiddenException(sellerDenialMessage(role, required));
    }
    request.sellerMember = { role, sellerStatus: seller.status };
    return true;
  }

  private required(context: ExecutionContext): SellerPermission | undefined {
    if (!this.reflector || typeof context.getHandler !== 'function')
      return undefined;
    return this.reflector.getAllAndOverride<SellerPermission | undefined>(
      SELLER_PERMISSION_KEY,
      [context.getHandler(), context.getClass()],
    );
  }
}
