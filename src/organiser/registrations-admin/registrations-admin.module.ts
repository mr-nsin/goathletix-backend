import { Module } from '@nestjs/common';
import { PublicThrottleModule } from '../../common/throttle/public-throttle.module';
import { SupabaseAuthGuard } from '../../auth/supabase-auth.guard';
import { OrganiserManagerGuard } from '../organiser.guard';
import { CompetitionsModule } from '../competitions/competitions.module';
import { CouponExtrasService } from './coupon-extras.service';
import {
  GuestTicketsController,
  HolderRegistrationsController,
  MyTicketsController,
  PublicCouponController,
  RegistrationsAdminController,
} from './registrations-admin.controller';
import { GuestTicketsService } from './guest-tickets.service';
import { HolderTicketsService } from './holder-tickets.service';
import { RegistrationsAdminService } from './registrations-admin.service';

/** SupabaseService comes from the global SupabaseModule; the guards only need it. */
@Module({
  imports: [PublicThrottleModule, CompetitionsModule],
  controllers: [
    RegistrationsAdminController,
    HolderRegistrationsController,
    MyTicketsController,
    PublicCouponController,
    GuestTicketsController,
  ],
  providers: [
    RegistrationsAdminService,
    HolderTicketsService,
    CouponExtrasService,
    GuestTicketsService,
    SupabaseAuthGuard,
    OrganiserManagerGuard,
  ],
})
export class RegistrationsAdminModule {}
