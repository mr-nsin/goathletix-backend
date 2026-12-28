import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { WebhooksService } from './webhooks.service';

export const DISPATCH_TICK_MS = 20_000;
/** While the tables are missing or the database is failing, wait this many ticks. */
const BACK_OFF_TICKS = 15;

/** A plain timer, no scheduling dependency. Off with WEBHOOKS_DISPATCH=off and in tests. Sending never touches a request. */
@Injectable()
export class WebhookDispatcher implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WebhookDispatcher.name);
  private every?: NodeJS.Timeout;
  private running = false;
  private skip = 0;

  constructor(private readonly webhooks: WebhooksService) {}

  onModuleInit() {
    if (
      process.env.WEBHOOKS_DISPATCH === 'off' ||
      process.env.NODE_ENV === 'test'
    )
      return;
    this.every = setInterval(() => void this.tick(), DISPATCH_TICK_MS);
    this.every.unref();
  }

  onModuleDestroy() {
    clearInterval(this.every);
  }

  async tick(): Promise<void> {
    if (this.running) return;
    if (this.skip > 0) {
      this.skip--;
      return;
    }
    this.running = true;
    try {
      await this.webhooks.dispatch();
    } catch (e) {
      this.skip = BACK_OFF_TICKS;
      this.logger.warn(
        `webhook dispatch failed: ${e instanceof Error ? e.message : 'unknown error'}`,
      );
    } finally {
      this.running = false;
    }
  }
}
