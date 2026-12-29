import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { OrganiserManagerGuard } from '../organiser.guard';
import {
  CommunicationsController,
  PublicUnsubscribeController,
} from './communications.controller';
import { WhatsappTemplatesController } from './whatsapp-templates.controller';
import { WhatsappTemplatesService } from './whatsapp-templates.service';
import { BroadcastDelivery } from './broadcast-delivery.service';
import { CommunicationsService } from './communications.service';
import { PublicThrottleModule } from '../../common/throttle/public-throttle.module';

@Module({
  imports: [AuthModule, PublicThrottleModule],
  controllers: [
    CommunicationsController,
    PublicUnsubscribeController,
    WhatsappTemplatesController,
  ],
  providers: [
    BroadcastDelivery,
    CommunicationsService,
    WhatsappTemplatesService,
    OrganiserManagerGuard,
  ],
  exports: [CommunicationsService],
})
export class CommunicationsModule {}
