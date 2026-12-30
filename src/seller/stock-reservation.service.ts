import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase.service';
import { type DbError, fail, isMissing } from './seller.shared';

/** How long stock is held for an unpaid order. The database keeps it between 1 and 60 minutes. */
export const HOLD_MINUTES = 15;

/** PostgREST and Postgres codes for a function the database does not have yet. */
const NO_FUNCTION = new Set(['PGRST202', '42883']);
const notApplied = (e: DbError) =>
  isMissing(e) || NO_FUNCTION.has(e.code ?? '');

type RpcAnswer = { data: unknown; error: DbError | null };

export interface PlaceGearOrder {
  /** The buyer's idempotency key (8 to 100 characters). A repeat returns the first order. */
  key: string;
  items: { variant_id: string; quantity: number }[];
  address: Record<string, unknown>;
}

export interface PlacedOrder {
  order_id: string;
  order_number: string;
  status: string;
  total_inr: number;
  hold_until: string | null;
}

type PlaceAnswer = Partial<PlacedOrder> & {
  result:
    'placed' | 'exists' | 'invalid' | 'unavailable' | 'insufficient_stock';
  variants?: string[];
};

/**
 * Stock holds for gear orders (SQL 20270110000001), for a buyer checkout that does not exist yet: there is no
 * route on purpose. The database does each step in one transaction; shipping and cancelling settle the hold
 * through a trigger, so nothing here touches quantities.
 */
@Injectable()
export class StockReservationService {
  private readonly logger = new Logger(StockReservationService.name);

  constructor(private readonly supabase: SupabaseService) {}

  private async call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = (await this.supabase.client.rpc(
      fn,
      args,
    )) as RpcAnswer;
    if (error) {
      if (notApplied(error))
        throw new ServiceUnavailableException(
          'Ordering gear is not switched on yet.',
        );
      return fail(this.logger, fn, error);
    }
    return data as T;
  }

  async place(userId: string, order: PlaceGearOrder): Promise<PlacedOrder> {
    // Holds that ran out are given back first, so they do not block this buyer until the next sweep.
    await this.releaseExpired();
    const answer = await this.call<PlaceAnswer>('place_gear_order', {
      p_user: userId,
      p_key: order.key,
      p_items: order.items,
      p_address: order.address,
      p_hold_minutes: HOLD_MINUTES,
    });
    if (answer.result === 'insufficient_stock')
      throw new ConflictException({
        message: 'There is not enough stock for some items.',
        variants: answer.variants ?? [],
      });
    if (answer.result === 'unavailable')
      throw new ConflictException({
        message: 'Some items are no longer on sale.',
        variants: answer.variants ?? [],
      });
    if (answer.result !== 'placed' && answer.result !== 'exists')
      throw new BadRequestException('Check the items and address.');
    const { result: _result, variants: _variants, ...placed } = answer;
    void _result;
    void _variants;
    return placed as PlacedOrder;
  }

  /**
   * For the payment webhook. 'cancelled' means the hold was already released: the money must be refunded.
   */
  confirm(orderId: string) {
    return this.call<'confirmed' | 'already_paid' | 'cancelled' | 'not_found'>(
      'confirm_gear_order',
      { p_order: orderId },
    );
  }

  /** Cancels unpaid orders past their hold. Returns how many; 0 when the SQL is not applied. Never throws. */
  async releaseExpired(): Promise<number> {
    try {
      const { data, error } = (await this.supabase.client.rpc(
        'release_expired_gear_holds',
        {},
      )) as RpcAnswer;
      if (error) {
        if (!notApplied(error))
          this.logger.warn(`release expired holds -> ${error.code ?? 'error'}`);
        return 0;
      }
      return Number(data ?? 0);
    } catch {
      this.logger.warn('release expired holds -> unreachable');
      return 0;
    }
  }
}
