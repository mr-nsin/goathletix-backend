import { Module } from '@nestjs/common';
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
