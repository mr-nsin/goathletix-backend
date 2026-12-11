import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase.service';
import type { CreateCouponDto } from './dto/ops.dto';

const COLUMNS =
  'id, code, discount_type, discount_value, usage_limit, used_count, event_id, ends_at, is_active, created_at';

interface DbError {
  code: string;
  message: string;
}

/** Discount codes owned by one organiser; every query is filtered by `organizer_id`. */
@Injectable()
export class OrganiserCouponsService {
  private readonly logger = new Logger(OrganiserCouponsService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async list(organizerId: string) {
    const { data, error } = await this.supabase.client
      .from('coupons')
      .select(COLUMNS)
      .eq('organizer_id', organizerId)
      .order('created_at', { ascending: false });
    if (error) this.fail('list', error);
    return data ?? [];
  }

  async create(organizerId: string, dto: CreateCouponDto) {
    if (dto.discount_type === 'percent' && dto.discount_value > 100) {
      throw new BadRequestException('A percentage cannot be more than 100');
    }
    if (dto.event_id) {
      const event = await this.supabase.client
        .from('events')
        .select('id')
        .eq('id', dto.event_id)
        .eq('organizer_id', organizerId)
        .maybeSingle();
      if (event.error) this.fail('event', event.error);
      if (!event.data) throw new NotFoundException('Event not found');
    }
    const { data, error } = await this.supabase.client
      .from('coupons')
      .insert({
        ...dto,
        code: dto.code.toUpperCase(),
        organizer_id: organizerId,
      })
      .select('id')
      .single();
    if (error) this.fail('create', error);
    return data;
  }

  async setActive(organizerId: string, couponId: string, isActive: boolean) {
    const { data, error } = await this.supabase.client
      .from('coupons')
      .update({ is_active: isActive })
      .eq('id', couponId)
      .eq('organizer_id', organizerId)
      .select('id')
      .maybeSingle();
    if (error) this.fail('update', error);
    if (!data) throw new NotFoundException('Coupon not found');
    return data;
  }

  private fail(action: string, error: DbError): never {
    if (error.code === '23505') {
      throw new ConflictException('That code is already taken');
    }
    this.logger.error(`${action} -> ${error.message}`);
    throw new InternalServerErrorException('Could not complete that request');
  }
}
