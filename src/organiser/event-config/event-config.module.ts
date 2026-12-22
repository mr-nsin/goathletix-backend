import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { OrganiserManagerGuard } from '../organiser.guard';
import {
  EventConfigController,
  LandingDefaultsController,
} from './event-config.controller';
import { EventConfigService } from './event-config.service';

@Module({
  imports: [AuthModule],
  controllers: [EventConfigController, LandingDefaultsController],
  providers: [EventConfigService, OrganiserManagerGuard],
})
export class EventConfigModule {}
