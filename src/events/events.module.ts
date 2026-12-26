import { Module } from '@nestjs/common';
import { PublicThrottleModule } from '../common/throttle/public-throttle.module';
import { EventsController } from './events.controller';
import { EventsService } from './events.service';

@Module({
  imports: [PublicThrottleModule],
  controllers: [EventsController],
  providers: [EventsService],
})
export class EventsModule {}
