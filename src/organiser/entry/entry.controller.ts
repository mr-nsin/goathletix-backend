import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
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
import { ApplyDto, DecideApplicationDto, SaveOnSpotDto } from './entry.dto';
import { EntryService } from './entry.service';

@Controller('organiser/:organizerId')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class EntryController {
  constructor(private readonly entry: EntryService) {}

  @Get('applications')
  @RequirePermission('participants.read')
  @Header('Cache-Control', 'no-store')
  list(@Param('organizerId', ParseUUIDPipe) organizerId: string) {
    return this.entry.list(organizerId);
  }

  @Patch('applications/:applicationId')
  @RequirePermission('participants.write')
  decide(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: DecideApplicationDto,
  ) {
    return this.entry.decide(organizerId, user.id, applicationId, dto.status);
  }

  /** The link lets people book after sales close, so only someone who may edit the event sees it. */
  @Get('events/:eventId/onspot')
  @RequirePermission('events.write')
  @Header('Cache-Control', 'no-store')
  onSpot(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    return this.entry.onSpot(organizerId, eventId);
  }

  @Put('events/:eventId/onspot')
  @RequirePermission('events.write')
  saveOnSpot(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: SaveOnSpotDto,
  ) {
    return this.entry.saveOnSpot(
      organizerId,
      user.id,
      eventId,
      dto.enabled,
      dto.renew === true,
    );
  }
}

/** Apply for an approval-based event, and check that application through its private link. */
@Controller('public')
@UseGuards(PublicThrottleGuard)
export class PublicApplicationController {
  constructor(private readonly entry: EntryService) {}

  @Post('events/:eventId/applications')
  @HttpCode(201)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  apply(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() dto: ApplyDto,
  ) {
    return this.entry.apply(eventId, dto);
  }

  @Get('applications/:token')
  @Header('Cache-Control', 'no-store')
  view(@Param('token') token: string) {
    return this.entry.view(token);
  }
}
