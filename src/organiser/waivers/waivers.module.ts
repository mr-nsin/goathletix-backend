import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { OrganiserManagerGuard } from '../organiser.guard';
import {
  PublicWaiversController,
  WaiversController,
} from './waivers.controller';
import { WaiversService } from './waivers.service';
import { PublicThrottleModule } from '../../common/throttle/public-throttle.module';

@Module({
  imports: [AuthModule, PublicThrottleModule],
  controllers: [WaiversController, PublicWaiversController],
  providers: [WaiversService, OrganiserManagerGuard],
})
export class WaiversModule {}
