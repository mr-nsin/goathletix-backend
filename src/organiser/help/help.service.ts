import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { failWith, isMissing, typed } from '../growth/growth.shared';
import type { HelpRequestDto } from './help.dto';

/** Unresolved requests one organiser may have at a time. */
export const MAX_OPEN = 20;
const COLUMNS =
  'id, category, subject, message, status, reply, created_at, updated_at';

export interface HelpRequest {
  id: string;
  category: string;
  subject: string;
  message: string;
  status: 'open' | 'in_progress' | 'resolved';
  reply: string | null;
  created_at: string;
  updated_at: string;
}

/** Help requests from an organiser team to GoAthletix. Every query is scoped to :organizerId. */
@Injectable()
export class HelpRequestsService {
  private readonly logger = new Logger(HelpRequestsService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async list(organizerId: string) {
    const { data, error } = await this.supabase.client
      .from('organiser_help_requests')
      .select(COLUMNS)
      .eq('organizer_id', organizerId)
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) {
      if (isMissing(error)) return { requests: [], setup_needed: true };
      failWith(this.logger, 'load your requests', error);
    }
    return {
      requests: typed<HelpRequest[]>(data ?? []),
      setup_needed: false,
    };
  }

  async create(organizerId: string, userId: string, dto: HelpRequestDto) {
    const open = await this.supabase.client
      .from('organiser_help_requests')
      .select('id', { count: 'exact', head: true })
      .eq('organizer_id', organizerId)
      .neq('status', 'resolved');
    if (open.error) failWith(this.logger, 'send your request', open.error);
    if ((open.count ?? 0) >= MAX_OPEN)
      throw new HttpException(
        'You already have many open requests. Wait for a reply before sending more.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    const { data, error } = await this.supabase.client
      .from('organiser_help_requests')
      .insert({
        organizer_id: organizerId,
        created_by: userId,
        category: dto.category,
        subject: dto.subject,
        message: dto.message,
      })
      .select(COLUMNS)
      .single();
    if (error) failWith(this.logger, 'send your request', error);
    return typed<HelpRequest>(data);
  }
}
