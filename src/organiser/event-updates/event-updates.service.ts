import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { assertEvent, failWith, isMissing } from '../growth/growth.shared';
import type { PostUpdateDto } from './event-updates.dto';

const COLUMNS = 'id, title, body, created_at';
/** Enough for one event; the ticket page shows them all. */
export const MAX_UPDATES = 30;
const NOT_SET_UP =
  'Ticket page updates are not set up yet. They will work once the database update is applied.';

/** Notes an organiser posts for booked people. Read on the ticket page, so nothing needs to be sent. */
@Injectable()
export class EventUpdatesService {
  private readonly logger = new Logger(EventUpdatesService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async list(organizerId: string, eventId: string) {
    await assertEvent(this.supabase, this.logger, organizerId, eventId);
    const { data, error } = await this.supabase.client
      .from('event_updates')
      .select(COLUMNS)
      .eq('organizer_id', organizerId)
      .eq('event_id', eventId)
      .order('created_at', { ascending: false })
      .limit(MAX_UPDATES);
    if (error) {
      if (isMissing(error)) return { data: [], ready: false };
      failWith(this.logger, 'load the updates', error);
    }
    return { data: data ?? [], ready: true };
  }

  async post(
    organizerId: string,
    eventId: string,
    userId: string,
    dto: PostUpdateDto,
  ) {
    const current = await this.list(organizerId, eventId);
    if (!current.ready) throw new ServiceUnavailableException(NOT_SET_UP);
    if (current.data.length >= MAX_UPDATES)
      throw new BadRequestException(
        `An event can hold ${MAX_UPDATES} updates. Delete an old one first`,
      );
    const { data, error } = await this.supabase.client
      .from('event_updates')
      .insert({
        organizer_id: organizerId,
        event_id: eventId,
        title: dto.title,
        body: dto.body,
        created_by: userId,
      })
      .select(COLUMNS)
      .single();
    if (error) failWith(this.logger, 'save the update', error);
    return data as unknown;
  }

  async remove(organizerId: string, eventId: string, updateId: string) {
    await assertEvent(this.supabase, this.logger, organizerId, eventId);
    const { data, error } = await this.supabase.client
      .from('event_updates')
      .delete()
      .eq('id', updateId)
      .eq('organizer_id', organizerId)
      .eq('event_id', eventId)
      .select('id');
    if (error) failWith(this.logger, 'delete the update', error);
    if (((data ?? []) as unknown[]).length === 0)
      throw new NotFoundException('Update not found');
    return { id: updateId, deleted: true };
  }
}
