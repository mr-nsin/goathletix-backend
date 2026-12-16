import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { PublicThrottleGuard } from './public-throttle.guard';

/** 30 requests per minute per client on any route that uses PublicThrottleGuard. */
@Module({
  imports: [
    ThrottlerModule.forRoot({ throttlers: [{ ttl: 60_000, limit: 30 }] }),
  ],
  providers: [PublicThrottleGuard],
  exports: [ThrottlerModule, PublicThrottleGuard],
})
export class PublicThrottleModule {}
