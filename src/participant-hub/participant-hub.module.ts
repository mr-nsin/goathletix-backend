import { Module } from '@nestjs/common';
import { PublicThrottleModule } from '../common/throttle/public-throttle.module';
import { ParticipantSelfServiceController } from './participant-hub.controller';
import { ParticipantSelfService } from './participant-hub.service';

@Module({
  imports: [PublicThrottleModule],
  controllers: [ParticipantSelfServiceController],
  providers: [ParticipantSelfService],
})
export class ParticipantSelfServiceModule {}
