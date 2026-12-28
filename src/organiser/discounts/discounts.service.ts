import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { istToday, unitPrice } from '../../registrations/registrations.logic';
import type { CategoryRow } from '../../registrations/registrations.logic';
import { SupabaseService } from '../../supabase.service';
import { assertEvent, failWith, isMissing } from '../growth/growth.shared';
import { writeAudit } from '../verification/audit-log';
import {
  bestRule,
  hasMemberCodeRule,
  memberCodeKnown,
  normaliseCode,
  type DiscountRule,
} from './discounts.logic';
import type { CreateDiscountRuleDto, DiscountQuoteDto } from './discounts.dto';

const COLUMNS =
  'id, kind, name, min_seats, discount_type, discount_value, member_code, member_emails, stacks_with_coupon, is_active, created_at';

/** Member email lists are personal data: the organiser sees how many, never the list again. */
const view = (r: DiscountRule) => {
  const { member_emails, ...rest } = r;
  return { ...rest, member_count: member_emails?.length ?? 0 };
};

@Injectable()
export class DiscountsService {
  private readonly logger = new Logger(DiscountsService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async list(organizerId: string, eventId: string) {
    await assertEvent(this.supabase, this.logger, organizerId, eventId);
    const { data, error } = await this.supabase.client
      .from('event_discount_rules')
      .select(COLUMNS)
      .eq('event_id', eventId)
      .order('created_at', { ascending: true });
    if (error) {
      if (isMissing(error)) return { data: [], setup_needed: true };
      failWith(this.logger, 'load discounts', error);
    }
    return {
      data: ((data ?? []) as unknown as DiscountRule[]).map(view),
      setup_needed: false,
    };
  }

  async create(
    organizerId: string,
    userId: string,
    eventId: string,
    dto: CreateDiscountRuleDto,
  ) {
    await assertEvent(this.supabase, this.logger, organizerId, eventId);
    if (dto.discount_type === 'percent' && dto.discount_value > 100)
      throw new BadRequestException('A percentage cannot be more than 100');
    const emails = [
      ...new Set((dto.member_emails ?? []).map((e) => e.trim().toLowerCase())),
    ];
    const code = normaliseCode(dto.member_code) || null;
    if (dto.kind === 'group' && (dto.min_seats ?? 1) < 2)
      throw new BadRequestException('A group needs at least 2 tickets');
    if (dto.kind === 'member' && !code && emails.length === 0)
      throw new BadRequestException('Give a member code or a member list');
    const { data, error } = await this.supabase.client
      .from('event_discount_rules')
      .insert({
        event_id: eventId,
        kind: dto.kind,
        name: dto.name,
        min_seats: dto.min_seats ?? 1,
        discount_type: dto.discount_type,
        discount_value: dto.discount_value,
        member_code: dto.kind === 'member' ? code : null,
        member_emails: dto.kind === 'member' ? emails : [],
        stacks_with_coupon: dto.stacks_with_coupon ?? false,
      })
      .select(COLUMNS)
      .single();
    if (error) failWith(this.logger, 'save the discount', error);
    const row = data as unknown as DiscountRule;
    await writeAudit(this.supabase, {
      organizerId,
      eventId,
      actorUserId: userId,
      action: 'discount.create',
      entityType: 'discount',
      entityId: row.id,
      summary: `Added a ${dto.kind} discount`,
    });
    return view(row);
  }

  async setActive(
    organizerId: string,
    userId: string,
    eventId: string,
    ruleId: string,
    isActive: boolean,
  ) {
    await assertEvent(this.supabase, this.logger, organizerId, eventId);
    const { data, error } = await this.supabase.client
      .from('event_discount_rules')
      .update({ is_active: isActive })
      .eq('id', ruleId)
      .eq('event_id', eventId)
      .select(COLUMNS)
      .maybeSingle();
    if (error) failWith(this.logger, 'save the discount', error);
    if (!data) throw new NotFoundException('Discount not found');
    await writeAudit(this.supabase, {
      organizerId,
      eventId,
      actorUserId: userId,
      action: 'discount.update',
      entityType: 'discount',
      entityId: ruleId,
      summary: isActive ? 'Switched a discount on' : 'Switched a discount off',
    });
    return view(data);
  }

  async remove(
    organizerId: string,
    userId: string,
    eventId: string,
    ruleId: string,
  ) {
    await assertEvent(this.supabase, this.logger, organizerId, eventId);
    const { data, error } = await this.supabase.client
      .from('event_discount_rules')
      .delete()
      .eq('id', ruleId)
      .eq('event_id', eventId)
      .select('id');
    if (error) failWith(this.logger, 'delete the discount', error);
    if (((data ?? []) as unknown[]).length === 0)
      throw new NotFoundException('Discount not found');
    await writeAudit(this.supabase, {
      organizerId,
      eventId,
      actorUserId: userId,
      action: 'discount.delete',
      entityType: 'discount',
      entityId: ruleId,
    });
    return { id: ruleId, deleted: true };
  }

  /** Public: the automatic discount for a ticket choice on a published, public event. */
  async quote(eventId: string, dto: DiscountQuoteDto) {
    const ev = await this.supabase.client
      .from('events')
      .select('id')
      .eq('id', eventId)
      .eq('visibility', 'public')
      .eq('publication_status', 'published')
      .maybeSingle();
    if (ev.error) failWith(this.logger, 'load the event', ev.error);
    if (!ev.data) throw new NotFoundException('Event not found');

    const none = {
      discount_inr: 0,
      label: null as string | null,
      stacks_with_coupon: false,
      has_member_code: false,
      member_code_valid: null as boolean | null,
    };
    const rules = await loadDiscountRules(this.supabase, eventId);
    if (rules === null)
      failWith(this.logger, 'load discounts', { message: '' });
    if (!rules.length) return none;
    const cats = await this.supabase.client
      .from('event_categories')
      .select(
        'id, price_inr, event_price_tiers(id, label, price_inr, valid_from, valid_until)',
      )
      .eq('event_id', eventId);
    if (cats.error) failWith(this.logger, 'load ticket types', cats.error);
    const today = istToday();
    const byId = new Map(
      ((cats.data ?? []) as unknown as CategoryRow[]).map((c) => [c.id, c]),
    );
    const seats = dto.seats.map((s) => {
      const cat = byId.get(s.category_id);
      return {
        price: (cat && unitPrice(cat, today)?.price) || 0,
        email: s.email,
      };
    });
    const code = dto.member_code?.trim();
    const best = bestRule(rules, seats, code);
    return {
      discount_inr: best?.total ?? 0,
      label: best?.rule.name ?? null,
      stacks_with_coupon: best?.rule.stacks_with_coupon ?? false,
      has_member_code: hasMemberCodeRule(rules),
      member_code_valid: code ? memberCodeKnown(rules, code) : null,
    };
  }
}

/** The active rules of an event. No table yet means none. `null` means the read failed. */
export async function loadDiscountRules(
  supabase: SupabaseService,
  eventId: string,
): Promise<DiscountRule[] | null> {
  const { data, error } = await supabase.client
    .from('event_discount_rules')
    .select(COLUMNS)
    .eq('event_id', eventId)
    .eq('is_active', true)
    .order('created_at', { ascending: true });
  if (error) return isMissing(error) ? [] : null;
  return data ?? [];
}
