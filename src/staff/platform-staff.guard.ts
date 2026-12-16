import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/supabase-auth.guard';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Parses STAFF_USER_IDS (comma-separated auth user UUIDs). Unset, empty or malformed entries yield nobody. */
export function parseStaffIds(raw: string | undefined): Set<string> {
  const ids = new Set<string>();
  for (const part of (raw ?? '').split(',')) {
    const id = part.trim().toLowerCase();
    if (UUID_RE.test(id)) ids.add(id);
  }
  return ids;
}

/**
 * Platform staff = a Supabase auth user whose id is listed in STAFF_USER_IDS. Use AFTER SupabaseAuthGuard
 * (it needs request.user). Fails closed: with the variable unset or empty nobody is staff.
 */
@Injectable()
export class PlatformStaffGuard implements CanActivate {
  private readonly staffIds = parseStaffIds(process.env.STAFF_USER_IDS);

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const id = request.user?.id?.toLowerCase();
    if (!id || !this.staffIds.has(id)) {
      throw new ForbiddenException('Platform staff only');
    }
    return true;
  }
}
