import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { SupabaseService } from '../supabase.service';
import {
  cleanComment,
  cleanTags,
  withinFeedbackWindow,
} from './booking-feedback.logic';
import type { BookingFeedbackDto } from './dto/booking-feedback.dto';

interface DbError {
  code?: string;
  message?: string;
}
const missing = (e: DbError | null) =>
  Boolean(e) &&
  (e?.code === '42P01' ||
    e?.code === 'PGRST205' ||
    /relation .* does not exist|could not find the table/i.test(
      e?.message ?? '',
    ));

/**
 * One rating per ticket after booking. The caller holds a ticket id (a random uuid handed out with the booking); that id must exist and be
 * recent. The server is the source of truth for "already rated": a second send updates the first. Feedback never blocks a booking, so a
 * missing table or a database hiccup answers `{ saved: false }` instead of an error.
 */
@Injectable()
export class BookingFeedbackService {
  private readonly logger = new Logger(BookingFeedbackService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async submit(dto: BookingFeedbackDto): Promise<{ saved: boolean }> {
    const client = this.supabase.client;
    const found = (await client
      .from('tickets')
      .select('id, event_id, buyer_id, created_at')
      .eq('id', dto.ticketId)
      .maybeSingle()) as {
      data: {
        id: string;
        event_id: string;
        buyer_id: string | null;
        created_at: string;
      } | null;
      error: DbError | null;
    };
    if (found.error) {
      this.logger.warn(`feedback ticket lookup: ${found.error.message}`);
      return { saved: false };
    }
    // The same answer for "no such ticket" and "too old": nothing here confirms which ticket ids exist.
    if (!found.data || !withinFeedbackWindow(found.data.created_at)) {
      throw new NotFoundException('Ticket not found');
    }
    const row = {
      ticket_id: found.data.id,
      event_id: found.data.event_id,
      user_id: found.data.buyer_id,
      rating: dto.rating,
      comment: cleanComment(dto.comment),
      tags: cleanTags(dto.tags),
    };
    const save = (r: object) =>
      client
        .from('booking_feedbacks')
        .upsert(r, { onConflict: 'ticket_id' }) as unknown as Promise<{
        error: DbError | null;
      }>;
    let { error } = await save(row);
    // The tags column comes from the 1-to-10 SQL file. Without it the rating and comment still save.
    if (error && /tags/i.test(error.message ?? '')) {
      const { tags: _tags, ...withoutTags } = row;
      void _tags;
      ({ error } = await save(withoutTags));
    }
    if (error) {
      if (!missing(error)) this.logger.warn(`feedback save: ${error.message}`);
      return { saved: false };
    }
    return { saved: true };
  }
}
