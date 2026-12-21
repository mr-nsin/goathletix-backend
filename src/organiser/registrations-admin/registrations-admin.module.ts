import { Module } from '@nestjs/common';
import { PublicThrottleModule } from '../../common/throttle/public-throttle.module';
import { SupabaseAuthGuard } from '../../auth/supabase-auth.guard';
import { OrganiserManagerGuard } from '../organiser.guard';
import { CouponExtrasService } from './coupon-extras.service';
import {
  HolderRegistrationsController,
  MyTicketsController,
  PublicCouponController,
  RegistrationsAdminController,
} from './registrations-admin.controller';
import { HolderTicketsService } from './holder-tickets.service';
import { RegistrationsAdminService } from './registrations-admin.service';

/** SupabaseService comes from the global SupabaseModule; the guards only need it. */
@Module({
  imports: [PublicThrottleModule],
  controllers: [
    RegistrationsAdminController,
    HolderRegistrationsController,
    MyTicketsController,
    PublicCouponController,
  ],
  providers: [
    RegistrationsAdminService,
    HolderTicketsService,
    CouponExtrasService,
    SupabaseAuthGuard,
    OrganiserManagerGuard,
  ],
})
export class RegistrationsAdminModule {}
