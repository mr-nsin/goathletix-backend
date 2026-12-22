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
import { SupabaseAuthGuard } from '../../auth/supabase-auth.guard';
import type { AuthUser } from '../../auth/supabase-auth.guard';
import { OrganiserManagerGuard } from '../organiser.guard';
import { RequirePermission } from '../permissions';
import { CommunicationsService } from './communications.service';
import {
  BroadcastDto,
  BroadcastsQueryDto,
  MessagesQueryDto,
  MessagesSummaryQueryDto,
  NotificationLogQueryDto,
} from './dto/communications.dto';
import { PublicThrottleGuard } from '../../common/throttle/public-throttle.guard';

@Controller('organiser/:organizerId')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class CommunicationsController {
  constructor(private readonly comms: CommunicationsService) {}

  @RequirePermission('communications.send')
  @Post('events/:eventId/broadcasts/preview')
  @HttpCode(200)
  preview(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() dto: BroadcastDto,
  ) {
    return this.comms.preview(organizerId, eventId, dto);
  }

  @RequirePermission('communications.send')
  @Post('events/:eventId/broadcasts')
  create(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: BroadcastDto,
  ) {
    return this.comms.create(organizerId, user.id, eventId, dto);
  }

  @RequirePermission('communications.read')
  @Get('broadcasts')
  list(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Query() query: BroadcastsQueryDto,
  ) {
    return this.comms.list(organizerId, query);
  }

  @RequirePermission('communications.read')
  @Get('broadcasts/:broadcastId')
  get(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('broadcastId', ParseUUIDPipe) broadcastId: string,
  ) {
    return this.comms.get(organizerId, broadcastId);
  }

  @RequirePermission('communications.send')
  @Post('broadcasts/:broadcastId/cancel')
  @HttpCode(200)
  cancel(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('broadcastId', ParseUUIDPipe) broadcastId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.comms.cancel(organizerId, user.id, broadcastId);
  }

  @RequirePermission('communications.read')
  @Get('notification-log')
  log(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @CurrentUser() user: AuthUser,
    @Query() query: NotificationLogQueryDto,
  ) {
    return this.comms.log(organizerId, user.id, query);
  }

  @RequirePermission('participants.read')
  @Get('events/:eventId/messages')
  messages(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Query() query: MessagesQueryDto,
  ) {
    return this.comms.messages(organizerId, eventId, query);
  }

  @RequirePermission('participants.read')
  @Get('messages/summary')
  messagesSummary(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Query() query: MessagesSummaryQueryDto,
  ) {
    return this.comms.messagesSummary(organizerId, query);
  }
}

/**
 * No login. GET only says whether the link is valid (mail scanners and link previewers prefetch GETs,
 * so a GET must never change anything). The opt-out is written by POST, from the button on the page.
 */
@Controller('unsubscribe')
@UseGuards(PublicThrottleGuard)
export class PublicUnsubscribeController {
  constructor(private readonly comms: CommunicationsService) {}

  @Get(':token')
  preview(@Param('token') token: string) {
    return this.comms.previewUnsubscribe(token);
  }

  @Post(':token')
  @HttpCode(200)
  unsubscribe(@Param('token') token: string) {
    return this.comms.unsubscribe(token);
  }
}
