import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
  type RawBodyRequest,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Min,
} from 'class-validator';
import type { Request } from 'express';
import { CurrentUser } from '../auth/current-user.decorator';
import { SupabaseAuthGuard, type AuthUser } from '../auth/supabase-auth.guard';
import { PublicThrottleGuard } from '../common/throttle/public-throttle.guard';
import { OrganiserManagerGuard } from '../organiser/organiser.guard';
import { RequirePermission } from '../organiser/permissions';
import { LedgerService } from './ledger.service';
import { PaymentsService } from './payments.service';
import { RefundsService } from './refunds.service';

export class CreateCheckoutDto {
  @IsUUID() order_id!: string;
}

export class VerifyPaymentDto {
  @IsString() @Length(5, 64) razorpay_order_id!: string;
  @IsString() @Length(5, 64) razorpay_payment_id!: string;
  @IsString() @Length(32, 128) razorpay_signature!: string;
}

export class SendRefundDto {
  @IsOptional() @IsInt() @Min(1) amountInr?: number;
}

@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get('config')
  config() {
    return this.payments.config();
  }

  /** The order id was given only to the person who booked. The amount is read from the order. */
  @Post('orders')
  @HttpCode(200)
  @UseGuards(PublicThrottleGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  create(@Body() dto: CreateCheckoutDto) {
    return this.payments.createCheckout(dto.order_id);
  }

  @Post('verify')
  @HttpCode(200)
  @UseGuards(PublicThrottleGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  verify(@Body() dto: VerifyPaymentDto) {
    return this.payments.verify(dto);
  }

  /** Signed by Razorpay; no other authentication and no rate limit, so retries are never turned away. */
  @Post('webhook')
  @HttpCode(200)
  webhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-razorpay-signature') signature: string,
  ) {
    return this.payments.webhook(req.rawBody, signature);
  }
}

@Controller('organiser/:organizerId/events/:eventId')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class RefundsController {
  constructor(private readonly refunds: RefundsService) {}

  @RequirePermission('participants.read')
  @Get('registrations/:ticketId/refund-quote')
  quote(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
  ) {
    return this.refunds.quote(organizerId, eventId, ticketId);
  }

  @RequirePermission('payments.mark')
  @Get('refund-all')
  previewAll(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    return this.refunds.eventRefundPreview(organizerId, eventId);
  }

  /** Cancelled events only. Sends one batch; the answer says how many are left. */
  @RequirePermission('payments.mark')
  @Post('refund-all')
  @HttpCode(200)
  refundAll(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.refunds.refundCancelledEvent(organizerId, eventId, user.id);
  }

  /** An add-on or upgrade bought after registration, once its entry is cancelled. */
  @RequirePermission('payments.mark')
  @Post('extras/:orderId/refund')
  @HttpCode(200)
  sendExtra(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: SendRefundDto,
  ) {
    return this.refunds.sendExtra(
      organizerId,
      eventId,
      orderId,
      user.id,
      dto.amountInr,
    );
  }

  @RequirePermission('payments.mark')
  @Post('cancellations/:cancellationId/refund')
  @HttpCode(200)
  send(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('cancellationId', ParseUUIDPipe) cancellationId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: SendRefundDto,
  ) {
    return this.refunds.send(
      organizerId,
      eventId,
      cancellationId,
      user.id,
      dto.amountInr,
    );
  }
}

@Controller('organiser/:organizerId')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class LedgerController {
  constructor(private readonly ledger: LedgerService) {}

  @RequirePermission('finance.read')
  @Get('ledger')
  statement(@Param('organizerId', ParseUUIDPipe) organizerId: string) {
    return this.ledger.statement(organizerId);
  }

  @RequirePermission('participants.read')
  @Get('events/:eventId/addon-orders')
  addons(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    return this.ledger.addons(organizerId, eventId);
  }
}
