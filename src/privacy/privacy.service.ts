import { Injectable, Logger } from '@nestjs/common';
import type { AuthUser } from '../auth/supabase-auth.guard';
import { failWith, isMissing, typed } from '../organiser/growth/growth.shared';
import { SupabaseService } from '../supabase.service';

const PAGE = 1000;
const MAX_PAGES = 10;

/**
 * Everything the export holds, one entry per table. Each is filtered by the caller's own id column and nothing else:
 * rows are never matched by email or mobile, so another person's data cannot come along. Secrets (QR tokens) stay out.
 */
export const EXPORT_SOURCES: Array<{
  section: string;
  table: string;
  columns: string;
  /** Columns that may hold the caller's id. */
  owner: string[];
}> = [
  {
    section: 'profile',
    table: 'profiles',
    columns: '*',
    owner: ['id'],
  },
  {
    section: 'orders',
    table: 'orders',
    columns:
      'id, order_number, status, total_inr, buyer_name, buyer_email, buyer_phone, placed_at',
    owner: ['user_id'],
  },
  {
    section: 'tickets',
    table: 'tickets',
    columns:
      'id, ticket_number, event_id, category_id, status, bib_number, price_inr, checked_in_at, created_at',
    owner: ['buyer_id', 'attendee_user_id'],
  },
  {
    section: 'participant_details',
    table: 'participants',
    columns: 'id, event_id, full_name, email, phone, gender, birth_date',
    owner: ['user_id'],
  },
  {
    section: 'reviews',
    table: 'event_reviews',
    columns: '*',
    owner: ['user_id'],
  },
  {
    section: 'saved_events',
    table: 'event_interests',
    columns: '*',
    owner: ['user_id'],
  },
  {
    section: 'team_memberships',
    table: 'organizer_members',
    columns: 'organizer_id, role, created_at',
    owner: ['user_id'],
  },
];

@Injectable()
export class PrivacyService {
  private readonly logger = new Logger(PrivacyService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async export(user: AuthUser) {
    const data: Record<string, unknown[]> = {};
    const unavailable: string[] = [];
    for (const source of EXPORT_SOURCES) {
      const rows: unknown[] = [];
      let missing = false;
      for (let page = 0; page < MAX_PAGES && !missing; page++) {
        const query = this.supabase.client
          .from(source.table)
          .select(source.columns);
        const scoped =
          source.owner.length === 1
            ? query.eq(source.owner[0], user.id)
            : // user.id comes from the verified token, never from the request.
              query.or(source.owner.map((c) => `${c}.eq.${user.id}`).join(','));
        const result = await scoped.range(page * PAGE, page * PAGE + PAGE - 1);
        if (result.error) {
          if (!isMissing(result.error))
            failWith(this.logger, 'prepare your data', result.error);
          missing = true;
          break;
        }
        const got = typed<unknown[]>(result.data ?? []);
        rows.push(...got);
        if (got.length < PAGE) break;
      }
      if (missing) unavailable.push(source.section);
      else data[source.section] = rows;
    }
    return {
      exported_at: new Date().toISOString(),
      account: { id: user.id, email: user.email, phone: user.phone },
      note: 'Holds records linked to this account. Bookings made without signing in are not linked to it: ask us about those from the Grievance officer page.',
      unavailable,
      data,
    };
  }

  async deletionStatus(userId: string) {
    const { data, error } = await this.supabase.client
      .from('privacy_requests')
      .select('created_at')
      .eq('user_id', userId)
      .eq('kind', 'deletion')
      .eq('status', 'open')
      .maybeSingle();
    if (error) {
      if (isMissing(error))
        return { setup_needed: true, requested_at: null as string | null };
      failWith(this.logger, 'load your request', error);
    }
    return {
      setup_needed: false,
      requested_at:
        typed<{ created_at: string } | null>(data)?.created_at ?? null,
    };
  }

  /** Records the request. Nothing is deleted here or by any job. */
  async requestDeletion(userId: string) {
    const { error } = await this.supabase.client
      .from('privacy_requests')
      .insert({ user_id: userId, kind: 'deletion' });
    // 23505: an open request already exists, which is the outcome asked for.
    if (error && error.code !== '23505')
      failWith(this.logger, 'record your request', error);
    return this.deletionStatus(userId);
  }
}
