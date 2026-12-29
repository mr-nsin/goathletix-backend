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
  CancellationsQueryDto,
  CancelTicketDto,
  ChangeRequestsQueryDto,
  DecideCancellationDto,
  DecideChangeDto,
  GuestRequestDto,
  MoveTicketTypeDto,
  RedemptionsQueryDto,
  RequestCancellationDto,
  RequestChangeDto,
  TransferTicketDto,
  ValidateCouponDto,
} from './dto/registrations-admin.dto';
import { GuestTicketsService } from './guest-tickets.service';
import { HolderTicketsService } from './holder-tickets.service';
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

  /** Emails the ticket link again to the participant, or the buyer when the participant has no address. */
  @RequirePermission('participants.write')
  @Post('events/:eventId/registrations/:ticketId/resend-ticket')
  @HttpCode(200)
  resendTicket(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
  ) {
    return this.registrations.resendTicket(organizerId, eventId, ticketId);
  }

  /** Owner or admin: move an entry to another ticket type of the event. No money moves; the price difference is audited. */
  @RequirePermission('participants.write')
  @Post('events/:eventId/registrations/:ticketId/move-ticket-type')
  @HttpCode(200)
  moveTicketType(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: MoveTicketTypeDto,
  ) {
    return this.registrations.moveTicketType(
      organizerId,
      eventId,
      ticketId,
      user.id,
      dto,
    );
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

  /** Participant cancellation requests for an event. */
  @RequirePermission('participants.read')
  @Get('events/:eventId/cancellation-requests')
  cancellationRequests(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Query() query: CancellationsQueryDto,
  ) {
    return this.registrations.listCancellationRequests(
      organizerId,
      eventId,
      query,
    );
  }

  /** Approve/reject one cancellation request. Approve cancels the ticket via cancel_registration. */
  @RequirePermission('participants.write')
  @Post('events/:eventId/cancellation-requests/:requestId/decision')
  @HttpCode(200)
  decideCancellation(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('requestId', ParseUUIDPipe) requestId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: DecideCancellationDto,
  ) {
    return this.registrations.decideCancellation(
      organizerId,
      eventId,
      requestId,
      user.id,
      dto,
    );
  }

  /** Organiser-initiated transfer of one entry to another attendee. */
  @RequirePermission('participants.write')
  @Post('events/:eventId/registrations/:ticketId/transfer')
  @HttpCode(200)
  transfer(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: TransferTicketDto,
  ) {
    return this.registrations.transferTicket(
      organizerId,
      eventId,
      ticketId,
      user.id,
      dto,
    );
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
  constructor(
    private readonly registrations: RegistrationsAdminService,
    private readonly tickets: HolderTicketsService,
  ) {}

  /** One of my tickets with its QR payload, the event's other ticket types, the policy and my requests. */
  @Get()
  detail(
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.tickets.detail(user.id, ticketId);
  }

  @Get('requests')
  requests(
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.tickets.requestsFor(user.id, ticketId);
  }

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

/** Holder side: the signed-in person's own tickets. */
@Controller('me/tickets')
@UseGuards(SupabaseAuthGuard)
export class MyTicketsController {
  constructor(private readonly tickets: HolderTicketsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.tickets.list(user.id);
  }
}

/** Public: guest manage-booking via qr_payload token. No auth. Rate limited. */
@Controller('guest/tickets')
@UseGuards(PublicThrottleGuard)
export class GuestTicketsController {
  constructor(private readonly guest: GuestTicketsService) {}

  @Get(':token')
  detail(@Param('token') token: string) {
    return this.guest.detail(token);
  }

  @Post(':token/requests')
  @HttpCode(200)
  request(@Param('token') token: string, @Body() dto: GuestRequestDto) {
    return this.guest.createRequest(token, dto);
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
