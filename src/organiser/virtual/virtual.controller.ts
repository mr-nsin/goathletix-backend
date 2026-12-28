import {
  Body,
  Controller,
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
  ActivityDecisionDto,
  SubmitActivityDto,
  VirtualSettingsDto,
} from './virtual.dto';
import { VirtualService } from './virtual.service';

@Controller('organiser/:organizerId/events/:eventId/virtual')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class VirtualController {
  constructor(private readonly virtual: VirtualService) {}

  @RequirePermission('participants.read')
  @Get()
  list(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    return this.virtual.list(organizerId, eventId);
  }

  @RequirePermission('events.write')
  @Patch()
  settings(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: VirtualSettingsDto,
  ) {
    return this.virtual.setVirtual(
      organizerId,
      user.id,
      eventId,
      dto.isVirtual,
    );
  }

  @RequirePermission('participants.write')
  @Post('activities/:activityId/decision')
  @HttpCode(200)
  decide(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('activityId', ParseUUIDPipe) activityId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: ActivityDecisionDto,
  ) {
    return this.virtual.decide(organizerId, user.id, eventId, activityId, dto);
  }
}

@Controller('me/tickets/:ticketId/activity')
@UseGuards(SupabaseAuthGuard)
export class MyActivityController {
  constructor(private readonly virtual: VirtualService) {}

  @Get()
  view(
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.virtual.mine(user.id, ticketId);
  }

  @Post()
  submit(
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: SubmitActivityDto,
  ) {
    return this.virtual.submitMine(user.id, ticketId, dto);
  }
}

@Controller('guest/tickets/:token/activity')
@UseGuards(PublicThrottleGuard)
export class GuestActivityController {
  constructor(private readonly virtual: VirtualService) {}

  @Get()
  view(@Param('token') token: string) {
    return this.virtual.guest(token);
  }

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  submit(@Param('token') token: string, @Body() dto: SubmitActivityDto) {
    return this.virtual.submitGuest(token, dto);
  }
}
