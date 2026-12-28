import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { PublicThrottleModule } from '../../common/throttle/public-throttle.module';
import { OrganiserManagerGuard } from '../organiser.guard';
import {
  GuestActivityController,
  MyActivityController,
  VirtualController,
} from './virtual.controller';
import { VirtualService } from './virtual.service';

@Module({
  imports: [AuthModule, PublicThrottleModule],
  controllers: [
    VirtualController,
    MyActivityController,
    GuestActivityController,
  ],
  providers: [VirtualService, OrganiserManagerGuard],
})
export class VirtualModule {}
