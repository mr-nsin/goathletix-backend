import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { SupabaseService } from '../supabase.service';
import { CreateEventDto, UpdateEventDto } from './dto/event.dto';

const COLUMNS =
  'id, slug, event_name, sport_type, start_date, end_date, city, state, venue, description, refund_policy, waiver_text, contact_email, publication_status, published_at, price_min_inr, price_max_inr, event_categories(id, label, price_inr, capacity, slots_taken, sort_order)';

interface DbError {
  code: string;
  message: string;
}

export interface EventRow {
  id: string;
  publication_status: string;
  [column: string]: unknown;
}

const CHECK_VIOLATION = '23514';
const BAD_INPUT_CODES = new Set([
  CHECK_VIOLATION,
  '23505',
  '23502',
  '22P02',
  '22007',
  '22008',
]);

const slugify = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'event';

/**
 * Events as their organiser sees them, drafts included. The service key bypasses RLS, so every
 * query on `events` here is filtered by `organizer_id`; OrganiserManagerGuard has already checked
 * that the caller manages that organiser.
 */
@Injectable()
export class OrganiserEventsService {
  private readonly logger = new Logger(OrganiserEventsService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async list(organizerId: string): Promise<EventRow[]> {
    const { data, error } = await this.supabase.client
      .from('events')
      .select(COLUMNS)
      .eq('organizer_id', organizerId)
      .order('start_date', { ascending: false });
    if (error) this.fail('list', error);
    const rows: unknown = data ?? [];
    return rows as EventRow[];
  }

  async get(organizerId: string, eventId: string): Promise<EventRow> {
    const { data, error } = await this.supabase.client
      .from('events')
      .select(COLUMNS)
      .eq('id', eventId)
      .eq('organizer_id', organizerId)
      .maybeSingle();
    if (error) this.fail('get', error);
    if (!data) throw new NotFoundException('Event not found');
    const row: unknown = data;
    return row as EventRow;
  }

  /** Always a draft: the column defaults to 'published', so the status is set explicitly. */
  async create(
    organizerId: string,
    userId: string,
    dto: CreateEventDto,
  ): Promise<{ id: string }> {
    const { categories, ...fields } = dto;
    const sourceId = `organiser_${randomUUID()}`;
    const prices = categories.map((c) => c.price_inr);
    const { data, error } = await this.supabase.client
      .from('events')
      .insert({
        ...fields,
        end_date: fields.end_date ?? fields.start_date,
        organizer_id: organizerId,
        created_by: userId,
        source_id: sourceId,
        md5_payload_hash: createHash('md5').update(sourceId).digest('hex'),
        slug: `${slugify(fields.event_name)}-${sourceId.slice(-6)}`,
        distance_options: categories.map((c) => c.label),
        price_min_inr: Math.min(...prices),
        price_max_inr: Math.max(...prices),
        ticketing_mode: 'platform',
        publication_status: 'draft',
      })
      .select('id')
      .single();
    if (error) this.fail('create', error);
    const created: unknown = data;
    const { id } = created as { id: string };

    const inserted = await this.supabase.client.from('event_categories').insert(
      categories.map((c, index) => ({
        ...c,
        event_id: id,
        sort_order: index,
      })),
    );
    if (inserted.error) {
      // Two requests, no transaction: take the half-made draft back out.
      const undo = await this.supabase.client
        .from('events')
        .delete()
        .eq('id', id)
        .eq('organizer_id', organizerId);
      if (undo.error) {
        this.logger.error(`orphan draft ${id} -> ${undo.error.message}`);
      }
      this.fail('create categories', inserted.error);
    }
    return { id };
  }

  async update(
    organizerId: string,
    eventId: string,
    dto: UpdateEventDto,
  ): Promise<EventRow> {
    await this.draft(organizerId, eventId);
    if (Object.keys(dto).length === 0) {
      throw new BadRequestException('Nothing to change');
    }
    const { error } = await this.supabase.client
      .from('events')
      .update({ ...dto })
      .eq('id', eventId)
      .eq('organizer_id', organizerId)
      .eq('publication_status', 'draft');
    if (error) this.fail('update', error);
    return this.get(organizerId, eventId);
  }

  /** The database trigger decides what a publishable event needs; its message lists what is missing. */
  async publish(organizerId: string, eventId: string): Promise<EventRow> {
    await this.draft(organizerId, eventId);
    const { error } = await this.supabase.client
      .from('events')
      .update({ publication_status: 'published' })
      .eq('id', eventId)
      .eq('organizer_id', organizerId);
    if (error?.code === CHECK_VIOLATION) {
      throw new UnprocessableEntityException(error.message);
    }
    if (error) this.fail('publish', error);
    return this.get(organizerId, eventId);
  }

  private async draft(organizerId: string, eventId: string): Promise<void> {
    const event = await this.get(organizerId, eventId);
    if (event.publication_status !== 'draft') {
      throw new ConflictException('Only a draft can be changed');
    }
  }

  private fail(action: string, error: DbError): never {
    if (BAD_INPUT_CODES.has(error.code)) {
      throw new BadRequestException('The event details are not valid');
    }
    this.logger.error(`${action} -> ${error.code}: ${error.message}`);
    throw new InternalServerErrorException('Could not complete the request');
  }
}
