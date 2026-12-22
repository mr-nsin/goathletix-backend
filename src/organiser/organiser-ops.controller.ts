import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/supabase-auth.guard';
import {
  AssignBibsDto,
  CreateCouponDto,
  OverviewQueryDto,
  ParticipantsQueryDto,
  StatsQueryDto,
  UpdateCouponDto,
  UpdateParticipantDto,
} from './dto/ops.dto';
import { OrganiserCouponsService } from './organiser-coupons.service';
import { OrganiserParticipantsService } from './organiser-participants.service';
import { OrganiserManagerGuard } from './organiser.guard';
import { RequirePermission } from './permissions';

/** Day-to-day running: figures, registrants, bibs, check-in and discount codes. */
@Controller('organiser/:organizerId')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class OrganiserOpsController {
  constructor(
    private readonly participants: OrganiserParticipantsService,
    private readonly coupons: OrganiserCouponsService,
  ) {}

  @RequirePermission('participants.read')
  @Get('overview')
  overview(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Query() query: OverviewQueryDto,
  ) {
    return this.participants.overview(organizerId, query);
  }

  @RequirePermission('participants.read')
  @Get('participants')
  list(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Query() query: ParticipantsQueryDto,
  ) {
    return this.participants.list(organizerId, query);
  }

  // Declared before participants/:ticketId so "stats" is never read as an id.
  @RequirePermission('participants.read')
  @Get('participants/stats')
  stats(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Query() query: StatsQueryDto,
  ) {
    return this.participants.stats(organizerId, query);
  }

  @RequirePermission('participants.write')
  @Patch('participants/:ticketId')
  update(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Body() dto: UpdateParticipantDto,
  ) {
    return this.participants.update(organizerId, ticketId, dto);
  }

  @RequirePermission('participants.write')
  @Post('participants/assign-bibs')
  @HttpCode(200)
  assignBibs(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Body() dto: AssignBibsDto,
  ) {
    return this.participants.assignBibs(organizerId, dto);
  }

  @RequirePermission('coupons.read')
  @Get('coupons')
  listCoupons(@Param('organizerId', ParseUUIDPipe) organizerId: string) {
    return this.coupons.list(organizerId);
  }

  @RequirePermission('coupons.write')
  @Post('coupons')
  createCoupon(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Body() dto: CreateCouponDto,
  ) {
    return this.coupons.create(organizerId, dto);
  }

  @RequirePermission('coupons.write')
  @Patch('coupons/:couponId')
  updateCoupon(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('couponId', ParseUUIDPipe) couponId: string,
    @Body() dto: UpdateCouponDto,
  ) {
    return this.coupons.setActive(organizerId, couponId, dto.is_active);
  }
}
