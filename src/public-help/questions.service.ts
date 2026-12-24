import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { SlidingWindowLimiter } from '../common/throttle/sliding-window';
import { failWith, typed } from '../organiser/growth/growth.shared';
import { SupabaseService } from '../supabase.service';
import type { AskQuestionDto } from './dto';

/** Questions one event takes in an hour, from everyone together. */
export const QUESTIONS_PER_EVENT_HOUR = 60;

const plain = (value: string) =>
  value
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f<>]/g, '')
    .trim();

@Injectable()
export class AskOrganiserService {
  private readonly logger = new Logger(AskOrganiserService.name);
  private readonly perEvent = new SlidingWindowLimiter(
    QUESTIONS_PER_EVENT_HOUR,
    3_600_000,
  );

  constructor(private readonly supabase: SupabaseService) {}

  /** Stores the question. The answer carries nothing the person typed. */
  async ask(eventId: string, dto: AskQuestionDto) {
    const ok = { received: true };
    // The hidden field only a script fills in: say thank you and keep nothing.
    if (dto.website) return ok;
    const name = plain(dto.name);
    const message = plain(dto.message);
    if (name.length < 2 || message.length < 5)
      throw new BadRequestException('Enter your name and your question');

    // The service role bypasses RLS: only a published event anyone may open takes questions.
    const event = await this.supabase.client
      .from('events')
      .select('id, organizer_id')
      .eq('id', eventId)
      .in('visibility', ['public', 'unlisted'])
      .eq('publication_status', 'published')
      .maybeSingle();
    if (event.error) failWith(this.logger, 'look up the event', event.error);
    const row = typed<{ organizer_id: string | null } | null>(event.data);
    if (!row?.organizer_id) throw new NotFoundException('Event not found');
    if (!this.perEvent.hit(eventId).allowed)
      throw new HttpException(
        'This event has had many questions just now. Please try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );

    const { error } = await this.supabase.client
      .from('organiser_questions')
      .insert({
        organizer_id: row.organizer_id,
        event_id: eventId,
        name,
        email: dto.email.trim().toLowerCase(),
        message,
      });
    if (error) failWith(this.logger, 'send your question', error);
    return ok;
  }
}
