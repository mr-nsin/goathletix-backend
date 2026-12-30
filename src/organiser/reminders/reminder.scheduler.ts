import {
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { RemindersService } from './reminders.service';

export const REMINDER_TICK_MS = 15 * 60_000;
export const REMINDER_FIRST_MS = 90_000;

/**
 * Looks for due reminders on a plain timer (no scheduling package). Each send is claimed in the database first, so
 * several servers, or a repeated round, cannot mail a person twice. Off with REMINDERS=off and in tests.
 */
@Injectable()
export class ReminderScheduler implements OnModuleInit, OnModuleDestroy {
  private first?: NodeJS.Timeout;
  private every?: NodeJS.Timeout;

  constructor(private readonly reminders: RemindersService) {}

  onModuleInit() {
    if (process.env.REMINDERS === 'off' || process.env.NODE_ENV === 'test')
      return;
    this.first = setTimeout(
      () => void this.reminders.runDue(),
      REMINDER_FIRST_MS,
    );
    this.every = setInterval(
      () => void this.reminders.runDue(),
      REMINDER_TICK_MS,
    );
    this.first.unref();
    this.every.unref();
  }

  onModuleDestroy() {
    clearTimeout(this.first);
    clearInterval(this.every);
  }
}
