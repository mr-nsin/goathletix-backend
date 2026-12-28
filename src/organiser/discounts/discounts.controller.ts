import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../../auth/current-user.decorator';
import {
  SupabaseAuthGuard,
  type AuthUser,
} from '../../auth/supabase-auth.guard';
import { PublicThrottleGuard } from '../../common/throttle/public-throttle.guard';
import { OrganiserManagerGuard } from '../organiser.guard';
import { RequirePermission } from '../permissions';
import {
  CreateDiscountRuleDto,
  DiscountQuoteDto,
  UpdateDiscountRuleDto,
} from './discounts.dto';
import { DiscountsService } from './discounts.service';

@Controller('organiser/:organizerId/events/:eventId/discounts')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class DiscountsController {
  constructor(private readonly discounts: DiscountsService) {}

  @RequirePermission('coupons.read')
  @Get()
  list(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    return this.discounts.list(organizerId, eventId);
  }

  @RequirePermission('coupons.write')
  @Post()
  create(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateDiscountRuleDto,
  ) {
    return this.discounts.create(organizerId, user.id, eventId, dto);
  }

  @RequirePermission('coupons.write')
  @Patch(':ruleId')
  update(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('ruleId', ParseUUIDPipe) ruleId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateDiscountRuleDto,
  ) {
    return this.discounts.setActive(
      organizerId,
      user.id,
      eventId,
      ruleId,
      dto.is_active,
    );
  }

  @RequirePermission('coupons.write')
  @Delete(':ruleId')
  remove(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('ruleId', ParseUUIDPipe) ruleId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.discounts.remove(organizerId, user.id, eventId, ruleId);
  }
}

@Controller('events/:eventId/discounts')
@UseGuards(PublicThrottleGuard)
export class PublicDiscountController {
  constructor(private readonly discounts: DiscountsService) {}

  @Post('quote')
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  quote(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() dto: DiscountQuoteDto,
  ) {
    return this.discounts.quote(eventId, dto);
  }
}
