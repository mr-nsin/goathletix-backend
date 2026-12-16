import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { OrganiserManagerGuard } from '../organiser.guard';
import {
  CommunicationsController,
  PublicUnsubscribeController,
} from './communications.controller';
import { CommunicationsService } from './communications.service';
import { PublicThrottleModule } from '../../common/throttle/public-throttle.module';

@Module({
  imports: [AuthModule, PublicThrottleModule],
  controllers: [CommunicationsController, PublicUnsubscribeController],
  providers: [CommunicationsService, OrganiserManagerGuard],
  exports: [CommunicationsService],
})
export class CommunicationsModule {}
