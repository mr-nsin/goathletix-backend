import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { failWith, isMissing, typed } from '../growth/growth.shared';

export const QUESTION_PAGE = 200;

interface QuestionRow {
  id: string;
  event_id: string;
  name: string;
  email: string;
  message: string;
  status: 'open' | 'answered';
  answered_at: string | null;
  created_at: string;
  event: { event_name: string | null } | null;
}

const COLUMNS =
  'id, event_id, name, email, message, status, answered_at, created_at, event:events(event_name)';

/** The organiser's inbox for "Ask the organiser". Every query is scoped to :organizerId. */
@Injectable()
export class QuestionsInboxService {
  private readonly logger = new Logger(QuestionsInboxService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async list(organizerId: string) {
    const { data, error } = await this.supabase.client
      .from('organiser_questions')
      .select(COLUMNS)
      .eq('organizer_id', organizerId)
      // Open ones first ('open' sorts after 'answered'), newest first within each.
      .order('status', { ascending: false })
      .order('created_at', { ascending: false })
      .range(0, QUESTION_PAGE - 1);
    if (error) {
      if (isMissing(error)) return { questions: [], setup_needed: true };
      failWith(this.logger, 'load the questions', error);
    }
    return {
      questions: typed<QuestionRow[]>(data ?? []).map(({ event, ...q }) => ({
        ...q,
        event_name: event?.event_name ?? 'Event',
      })),
      setup_needed: false,
    };
  }

  async setStatus(
    organizerId: string,
    userId: string,
    questionId: string,
    status: 'open' | 'answered',
  ) {
    const answered = status === 'answered';
    const { data, error } = await this.supabase.client
      .from('organiser_questions')
      .update({
        status,
        answered_at: answered ? new Date().toISOString() : null,
        answered_by: answered ? userId : null,
      })
      .eq('id', questionId)
      .eq('organizer_id', organizerId)
      .select('id');
    if (error) failWith(this.logger, 'save the question', error);
    if (((data ?? []) as unknown[]).length === 0)
      throw new NotFoundException('Question not found');
    return { id: questionId, status };
  }
}
