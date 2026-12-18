import { Module } from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/supabase-auth.guard';
import { PlatformStaffGuard } from './platform-staff.guard';
import {
  StaffKycController,
  StaffPanRevealController,
} from './staff-kyc.controller';
import { StaffKycService } from './staff-kyc.service';

/** SupabaseService comes from the global SupabaseModule. Env: STAFF_USER_IDS (comma-separated auth user UUIDs). */
@Module({
  controllers: [StaffKycController, StaffPanRevealController],
  providers: [StaffKycService, SupabaseAuthGuard, PlatformStaffGuard],
})
export class StaffModule {}
