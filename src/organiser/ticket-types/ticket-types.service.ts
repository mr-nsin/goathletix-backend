import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { cast, writeAudit } from '../waivers/audit-log';
import {
  CreateTicketTypeDto,
  UpdateTicketTypeDto,
} from './dto/ticket-type.dto';

const TYPE_COLUMNS =
  'id, event_id, label, description, price_inr, capacity, slots_taken, sales_start_at, sales_end_at, is_sold_out, is_hidden, is_active, sort_order, created_at, updated_at';
/** A seat is held in these states (matches enforce_ticket_capacity, migration 0022). */
const HELD = ['reserved', 'confirmed', 'checked_in'];
/** Money has been taken in these states. */
const PAID = ['confirmed', 'checked_in', 'no_show', 'transferred'];

interface DbError {
  code?: string;
  message: string;
}

export interface TypeRow {
  id: string;
  event_id: string;
  label: string;
  price_inr: number | null;
  capacity: number | null;
  slots_taken: number | null;
  sales_start_at: string | null;
  sales_end_at: string | null;
  is_active?: boolean;
  [column: string]: unknown;
}

@Injectable()
export class TicketTypesService {
  private readonly logger = new Logger(TicketTypesService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async list(organizerId: string, eventId: string) {
    await this.assertEvent(organizerId, eventId);
    const { data, error } = await this.supabase.client
      .from('event_categories')
      .select(TYPE_COLUMNS)
      .eq('event_id', eventId)
      .order('sort_order', { ascending: true });
    if (error) this.fail('list', error);
    return { data: cast<TypeRow[]>(data ?? []) };
  }

  async create(
    organizerId: string,
    userId: string,
    eventId: string,
    dto: CreateTicketTypeDto,
  ) {
    await this.assertEvent(organizerId, eventId);
    this.checkWindow(dto.salesStartAt ?? null, dto.salesEndAt ?? null);
    const last = await this.supabase.client
      .from('event_categories')
      .select('sort_order')
      .eq('event_id', eventId)
      .order('sort_order', { ascending: false })
      .limit(1);
    const top = cast<{ sort_order: number }[] | null>(last.data)?.[0];
    const { data, error } = await this.supabase.client
      .from('event_categories')
      .insert({
        event_id: eventId,
        label: dto.name,
        price_inr: dto.priceInr,
        capacity: dto.capacity ?? null,
        slots_taken: 0,
        description: dto.description ?? null,
        sales_start_at: dto.salesStartAt ?? null,
        sales_end_at: dto.salesEndAt ?? null,
        sort_order: (top?.sort_order ?? -1) + 1,
      })
      .select(TYPE_COLUMNS)
      .single();
    if (error) {
      if ((error as DbError).code === '23505') {
        throw new ConflictException(
          'This event already has a ticket type with that name',
        );
      }
      this.fail('create', error);
    }
    const row = cast<TypeRow>(data);
    await writeAudit(this.supabase, this.logger, {
      organizerId,
      eventId,
      actorUserId: userId,
      action: 'ticket_type.create',
      entityType: 'event_category',
      entityId: row.id,
      summary: `Added ticket type "${dto.name}"`,
      changes: { price_inr: dto.priceInr, capacity: dto.capacity ?? null },
    });
    return row;
  }

  async update(
    organizerId: string,
    userId: string,
    eventId: string,
    typeId: string,
    dto: UpdateTicketTypeDto,
  ) {
    await this.assertEvent(organizerId, eventId);
    const found = await this.supabase.client
      .from('event_categories')
      .select(TYPE_COLUMNS)
      .eq('id', typeId)
      .eq('event_id', eventId)
      .maybeSingle();
    if (found.error) this.fail('load', found.error);
    if (!found.data) throw new NotFoundException('Ticket type not found');
    const current = cast<TypeRow>(found.data);

    const patch: Record<string, unknown> = {};
    const changes: Record<string, unknown> = {};

    if (dto.name !== undefined && dto.name !== current.label) {
      patch.label = dto.name;
      changes.label = 'changed';
    }
    if (dto.description !== undefined) {
      patch.description = dto.description;
      changes.description = 'changed';
    }
    if (dto.isActive !== undefined && dto.isActive !== current.is_active) {
      patch.is_active = dto.isActive;
      changes.is_active = dto.isActive;
    }

    if (dto.capacity !== undefined && dto.capacity !== current.capacity) {
      const held = Math.max(
        current.slots_taken ?? 0,
        await this.count(typeId, HELD),
      );
      if (dto.capacity < held) {
        throw new BadRequestException(
          `Capacity cannot be lower than the ${held} slots already taken`,
        );
      }
      patch.capacity = dto.capacity;
      changes.capacity = { from: current.capacity, to: dto.capacity };
    }

    if (dto.priceInr !== undefined && dto.priceInr !== current.price_inr) {
      const paid = await this.count(typeId, PAID, true);
      if (paid > 0) {
        if (dto.allowPriceChange !== true || !dto.reason) {
          throw new ConflictException(
            `${paid} paid ticket(s) exist at the current price; send allowPriceChange: true and a reason to change it`,
          );
        }
        changes.price_change_reason = dto.reason;
        changes.paid_tickets_at_old_price = paid;
      }
      patch.price_inr = dto.priceInr;
      changes.price_inr = { from: current.price_inr, to: dto.priceInr };
    }

    const start =
      dto.salesStartAt !== undefined
        ? dto.salesStartAt
        : current.sales_start_at;
    const end =
      dto.salesEndAt !== undefined ? dto.salesEndAt : current.sales_end_at;
    if (dto.salesStartAt !== undefined || dto.salesEndAt !== undefined) {
      this.checkWindow(start, end);
      if (dto.salesStartAt !== undefined) {
        patch.sales_start_at = dto.salesStartAt;
        changes.sales_start_at = 'changed';
      }
      if (dto.salesEndAt !== undefined) {
        patch.sales_end_at = dto.salesEndAt;
        changes.sales_end_at = 'changed';
      }
    }

    if (Object.keys(patch).length === 0) return current;

    const { data, error } = await this.supabase.client
      .from('event_categories')
      .update(patch)
      .eq('id', typeId)
      .eq('event_id', eventId)
      .select(TYPE_COLUMNS)
      .single();
    if (error) {
      if ((error as DbError).code === '23505') {
        throw new ConflictException(
          'This event already has a ticket type with that name',
        );
      }
      this.fail('update', error);
    }
    await writeAudit(this.supabase, this.logger, {
      organizerId,
      eventId,
      actorUserId: userId,
      action: 'ticket_type.update',
      entityType: 'event_category',
      entityId: typeId,
      summary: `Updated ticket type "${current.label}"`,
      changes,
    });
    return cast<TypeRow>(data);
  }

  private checkWindow(start: string | null, end: string | null) {
    if (start && end && Date.parse(end) <= Date.parse(start)) {
      throw new BadRequestException('salesEndAt must be after salesStartAt');
    }
  }

  private async count(typeId: string, statuses: string[], pricedOnly = false) {
    let q = this.supabase.client
      .from('tickets')
      .select('id', { count: 'exact', head: true })
      .eq('category_id', typeId)
      .in('status', statuses);
    if (pricedOnly) q = q.gt('price_inr', 0);
    const { count, error } = await q;
    if (error) this.fail('count tickets', error);
    return count ?? 0;
  }

  /** 404 unless the event belongs to this organiser. */
  private async assertEvent(organizerId: string, eventId: string) {
    const { data, error } = await this.supabase.client
      .from('events')
      .select('id')
      .eq('id', eventId)
      .eq('organizer_id', organizerId)
      .maybeSingle();
    if (error) this.fail('event lookup', error);
    if (!data) throw new NotFoundException('Event not found');
  }

  private fail(what: string, error: DbError): never {
    this.logger.error(`ticket types ${what} -> ${error.message}`);
    throw new InternalServerErrorException('Could not complete the request');
  }
}
