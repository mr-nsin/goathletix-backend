import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { PublicThrottleGuard } from './public-throttle.guard';

/**
 * Higher limit for public catalogue reads: the web server renders pages from one address, so its requests share
 * a single bucket.
 */
export const PUBLIC_READS_PER_MINUTE = 300;

/** 30 requests per minute per client on any route that uses PublicThrottleGuard. */
@Module({
  imports: [
    ThrottlerModule.forRoot({ throttlers: [{ ttl: 60_000, limit: 30 }] }),
  ],
  providers: [PublicThrottleGuard],
  exports: [ThrottlerModule, PublicThrottleGuard],
})
export class PublicThrottleModule {}
