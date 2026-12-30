import {
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { StockReservationService } from './stock-reservation.service';

export const STOCK_HOLD_TICK_MS = 2 * 60_000;

/** Gives back stock held by unpaid orders, on a plain timer. Off with STOCK_HOLDS=off and in tests. */
@Injectable()
export class StockHoldScheduler implements OnModuleInit, OnModuleDestroy {
  private every?: NodeJS.Timeout;

  constructor(private readonly stock: StockReservationService) {}

  onModuleInit() {
    if (process.env.STOCK_HOLDS === 'off' || process.env.NODE_ENV === 'test')
      return;
    this.every = setInterval(
      () => void this.stock.releaseExpired(),
      STOCK_HOLD_TICK_MS,
    );
    this.every.unref();
  }

  onModuleDestroy() {
    clearInterval(this.every);
  }
}
