import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../auth/current-user.decorator';
import {
  SupabaseAuthGuard,
  type AuthUser,
} from '../../auth/supabase-auth.guard';
import { OrganiserManagerGuard } from '../organiser.guard';
import { RequirePermission } from '../permissions';
import { CouponExtrasService } from './coupon-extras.service';
import {
  CancelTicketDto,
  ChangeRequestsQueryDto,
  DecideChangeDto,
  RedemptionsQueryDto,
  RequestCancellationDto,
  RequestChangeDto,
  ValidateCouponDto,
} from './dto/registrations-admin.dto';
import { RegistrationsAdminService } from './registrations-admin.service';
import { PublicThrottleGuard } from '../../common/throttle/public-throttle.guard';

/** Organiser side: cancel, restore, decide change requests, coupon redemptions. */
@Controller('organiser/:organizerId')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class RegistrationsAdminController {
  constructor(
    private readonly registrations: RegistrationsAdminService,
    private readonly coupons: CouponExtrasService,
  ) {}

  @RequirePermission('participants.write')
  @Post('tickets/:ticketId/cancel')
  @HttpCode(200)
  cancel(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CancelTicketDto,
  ) {
    return this.registrations.cancel(organizerId, ticketId, user.id, dto);
  }

  /** Owner or admin: money for a pending entry arrived outside the site (cash, UPI, bank). Confirms the ticket; audited. */
  @RequirePermission('payments.mark')
  @Post('events/:eventId/registrations/:ticketId/mark-paid')
  @HttpCode(200)
  markPaid(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.registrations.markPaid(organizerId, eventId, ticketId, user.id);
  }

  @RequirePermission('participants.write')
  @Post('tickets/:ticketId/restore')
  @HttpCode(200)
  restore(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.registrations.restore(organizerId, ticketId, user.id);
  }

  @RequirePermission('participants.read')
  @Get('events/:eventId/change-requests')
  changeRequests(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Query() query: ChangeRequestsQueryDto,
  ) {
    return this.registrations.listChangeRequests(organizerId, eventId, query);
  }

  @RequirePermission('participants.write')
  @Post('change-requests/:requestId/decision')
  @HttpCode(200)
  decide(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('requestId', ParseUUIDPipe) requestId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: DecideChangeDto,
  ) {
    return this.registrations.decide(organizerId, requestId, user.id, dto);
  }

  @RequirePermission('coupons.read')
  @Get('coupons/:couponId/redemptions')
  redemptions(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('couponId', ParseUUIDPipe) couponId: string,
    @Query() query: RedemptionsQueryDto,
  ) {
    return this.coupons.redemptions(organizerId, couponId, query);
  }
}

/** Holder side: a signed-in user asks about their own entry. */
@Controller('me/tickets/:ticketId')
@UseGuards(SupabaseAuthGuard)
export class HolderRegistrationsController {
  constructor(private readonly registrations: RegistrationsAdminService) {}

  @Post('cancellation-request')
  requestCancellation(
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: RequestCancellationDto,
  ) {
    return this.registrations.requestCancellation(user.id, ticketId, dto);
  }

  @Post('change-requests')
  requestChange(
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: RequestChangeDto,
  ) {
    return this.registrations.requestChange(user.id, ticketId, dto);
  }
}

/** Public: check a discount code for an event. Rate limited by PublicThrottleGuard. */
@Controller('events/:eventId/coupons')
@UseGuards(PublicThrottleGuard)
export class PublicCouponController {
  constructor(private readonly coupons: CouponExtrasService) {}

  @Post('validate')
  @HttpCode(200)
  validate(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() dto: ValidateCouponDto,
  ) {
    return this.coupons.validate(eventId, dto.code);
  }
}
