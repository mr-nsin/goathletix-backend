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
import { Audited } from '../common/audit/audit-context';
import { CurrentUser } from '../auth/current-user.decorator';
import { SupabaseAuthGuard, type AuthUser } from '../auth/supabase-auth.guard';
import {
  ApproveKycDto,
  KycQueueQueryDto,
  PanRevealRequestDto,
  RejectKycDto,
  RequestMoreInfoDto,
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

  @Audited()
  @Post(':orgId/kyc/approve')
  @HttpCode(200)
  approve(
    @Param('orgId', ParseUUIDPipe) orgId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: ApproveKycDto,
  ) {
    return this.service.approve(orgId, user.id, dto.note);
  }

  @Audited()
  @Post(':orgId/kyc/reject')
  @HttpCode(200)
  reject(
    @Param('orgId', ParseUUIDPipe) orgId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: RejectKycDto,
  ) {
    return this.service.reject(orgId, user.id, dto.note);
  }

  @Audited()
  @Post(':orgId/kyc/request-more-info')
  @HttpCode(200)
  requestMoreInfo(
    @Param('orgId', ParseUUIDPipe) orgId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: RequestMoreInfoDto,
  ) {
    return this.service.requestMoreInfo(orgId, user.id, dto);
  }

  @Audited()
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

/** Dual control for PAN reveal: one staff member requests, a different one approves, the requester reveals once. */
@Controller('staff/kyc')
@UseGuards(SupabaseAuthGuard, PlatformStaffGuard)
export class StaffPanRevealController {
  constructor(private readonly service: StaffKycService) {}

  @Audited()
  @Post(':orgId/pan-reveal-request')
  @HttpCode(201)
  request(
    @Param('orgId', ParseUUIDPipe) orgId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: PanRevealRequestDto,
  ) {
    return this.service.requestPanReveal(orgId, user.id, dto);
  }

  @Audited()
  @Post('pan-reveal-requests/:requestId/approve')
  @HttpCode(200)
  approve(
    @Param('requestId', ParseUUIDPipe) requestId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.approvePanReveal(requestId, user.id);
  }
}
