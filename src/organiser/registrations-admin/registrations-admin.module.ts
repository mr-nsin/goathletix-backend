import { Module } from '@nestjs/common';
import { PublicThrottleModule } from '../../common/throttle/public-throttle.module';
import { SupabaseAuthGuard } from '../../auth/supabase-auth.guard';
import { OrganiserManagerGuard } from '../organiser.guard';
import { CouponExtrasService } from './coupon-extras.service';
import {
  HolderRegistrationsController,
  PublicCouponController,
  RegistrationsAdminController,
} from './registrations-admin.controller';
import { RegistrationsAdminService } from './registrations-admin.service';

/** SupabaseService comes from the global SupabaseModule; the guards only need it. */
@Module({
  imports: [PublicThrottleModule],
  controllers: [
    RegistrationsAdminController,
    HolderRegistrationsController,
    PublicCouponController,
  ],
  providers: [
    RegistrationsAdminService,
    CouponExtrasService,
    SupabaseAuthGuard,
    OrganiserManagerGuard,
  ],
})
export class RegistrationsAdminModule {}
