import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { DomainsService } from './domains.service';

export const RECHECK_TICK_MS = 15 * 60_000;
export const RECHECK_FIRST_MS = 60_000;

/**
 * Looks at custom domains again on a timer (GA-076): a lapsed one stops resolving, a newly pointed one starts
 * working without anyone pressing Check. A plain timer: no scheduling dependency. Off with DOMAIN_RECHECK=off and
 * in tests. With several servers each runs its own timer; checks are safe to repeat.
 */
@Injectable()
export class DomainRecheck implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DomainRecheck.name);
  private first?: NodeJS.Timeout;
  private every?: NodeJS.Timeout;
  private running = false;

  constructor(private readonly domains: DomainsService) {}

  onModuleInit() {
    if (process.env.DOMAIN_RECHECK === 'off' || process.env.NODE_ENV === 'test')
      return;
    this.first = setTimeout(() => void this.tick(), RECHECK_FIRST_MS);
    this.every = setInterval(() => void this.tick(), RECHECK_TICK_MS);
    // A waiting timer must never keep the process alive.
    this.first.unref();
    this.every.unref();
  }

  onModuleDestroy() {
    clearTimeout(this.first);
    clearInterval(this.every);
  }

  /** One round. Never throws; a round still running is not doubled. */
  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const checked = await this.domains.recheckDue();
      if (checked > 0) this.logger.log(`re-checked ${checked} domain(s)`);
    } catch (e) {
      this.logger.warn(
        `scheduled domain check failed: ${e instanceof Error ? e.message : 'unknown error'}`,
      );
    } finally {
      this.running = false;
    }
  }
}
