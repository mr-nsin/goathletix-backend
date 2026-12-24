import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { SupabaseService } from '../supabase.service';

export interface AuthUser {
  id: string;
  email: string | null;
  phone: string | null;
}

export type AuthenticatedRequest = Request & { user?: AuthUser };

@Injectable()
export class SupabaseAuthGuard implements CanActivate {
  constructor(private readonly supabase: SupabaseService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const header = request.headers?.authorization;
    const match =
      typeof header === 'string' ? /^Bearer\s+(\S+)$/i.exec(header) : null;
    if (!match) {
      throw new UnauthorizedException(
        'Missing or invalid authentication token',
      );
    }

    // A Supabase we cannot reach says nothing about the token: try once more, then answer 503, never 401,
    // so the browser does not tell a signed-in person that their session ended.
    let checked = await this.verify(match[1]);
    if (checked === 'unreachable') checked = await this.verify(match[1]);
    if (checked === 'unreachable') {
      throw new ServiceUnavailableException(
        'Could not check your sign-in just now. Try again in a moment.',
      );
    }
    const user = checked;
    if (!user) {
      throw new UnauthorizedException(
        'Missing or invalid authentication token',
      );
    }

    request.user = {
      id: user.id,
      email: user.email || null,
      phone: user.phone || null,
    };
    return true;
  }

  private async verify(
    token: string,
  ): Promise<
    { id: string; email?: string; phone?: string } | null | 'unreachable'
  > {
    try {
      const { data, error } = await this.supabase.client.auth.getUser(token);
      if (!error) return data.user;
      const transient =
        error.name === 'AuthRetryableFetchError' ||
        error.status === 0 ||
        (error.status ?? 0) >= 500;
      return transient ? 'unreachable' : null;
    } catch {
      return 'unreachable';
    }
  }
}
