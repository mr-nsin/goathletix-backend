import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '../auth/current-user.decorator';
import { SupabaseAuthGuard, type AuthUser } from '../auth/supabase-auth.guard';
import {
  ApproveKycDto,
  KycQueueQueryDto,
  RejectKycDto,
  RevealPanDto,
} from './dto/staff.dto';
import { PlatformStaffGuard } from './platform-staff.guard';
import { StaffKycService } from './staff-kyc.service';

/** Platform-staff KYC review. Guard order matters: authenticate, then check the allowlist. */
@Controller('staff/organisers')
@UseGuards(SupabaseAuthGuard, PlatformStaffGuard)
export class StaffKycController {
  constructor(private readonly service: StaffKycService) {}

  @Get()
  queue(@Query() query: KycQueueQueryDto) {
    return this.service.queue(query);
  }

  @Get(':orgId/review')
  review(@Param('orgId', ParseUUIDPipe) orgId: string) {
    return this.service.review(orgId);
  }

  @Post(':orgId/kyc/approve')
  @HttpCode(200)
  approve(
    @Param('orgId', ParseUUIDPipe) orgId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: ApproveKycDto,
  ) {
    return this.service.approve(orgId, user.id, dto.note);
  }

  @Post(':orgId/kyc/reject')
  @HttpCode(200)
  reject(
    @Param('orgId', ParseUUIDPipe) orgId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: RejectKycDto,
  ) {
    return this.service.reject(orgId, user.id, dto.note);
  }

  @Post(':orgId/pan/reveal')
  @HttpCode(200)
  reveal(
    @Param('orgId', ParseUUIDPipe) orgId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: RevealPanDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return this.service.revealPan(orgId, user.id, dto);
  }
}
