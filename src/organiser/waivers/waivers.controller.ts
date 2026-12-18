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
import { CurrentUser } from '../../auth/current-user.decorator';
import { SupabaseAuthGuard } from '../../auth/supabase-auth.guard';
import type { AuthUser } from '../../auth/supabase-auth.guard';
import { OrganiserManagerGuard } from '../organiser.guard';
import { RequirePermission } from '../permissions';
import {
  CreateWaiverDto,
  RecordSignatureDto,
  UpdateWaiverDto,
} from './dto/waiver.dto';
import { WaiversService } from './waivers.service';
import { PublicThrottleGuard } from '../../common/throttle/public-throttle.guard';

@Controller('organiser/:organizerId')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class WaiversController {
  constructor(private readonly waivers: WaiversService) {}

  @RequirePermission('settings.read')
  @Get('waivers')
  list(@Param('organizerId', ParseUUIDPipe) organizerId: string) {
    return this.waivers.list(organizerId);
  }

  @RequirePermission('settings.write')
  @Post('waivers')
  create(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateWaiverDto,
  ) {
    return this.waivers.create(organizerId, user.id, dto);
  }

  @RequirePermission('settings.write')
  @Patch('waivers/:waiverId')
  update(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('waiverId', ParseUUIDPipe) waiverId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateWaiverDto,
  ) {
    return this.waivers.update(organizerId, user.id, waiverId, dto);
  }

  @RequirePermission('settings.write')
  @Post('waivers/:waiverId/deactivate')
  @HttpCode(200)
  deactivate(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('waiverId', ParseUUIDPipe) waiverId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.waivers.deactivate(organizerId, user.id, waiverId);
  }

  @RequirePermission('settings.read')
  @Get('events/:eventId/waivers/coverage')
  coverage(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    return this.waivers.coverage(organizerId, eventId);
  }

  @RequirePermission('participants.write')
  @Post('tickets/:ticketId/waivers/:waiverId/record')
  record(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Param('waiverId', ParseUUIDPipe) waiverId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: RecordSignatureDto,
  ) {
    return this.waivers.recordOffline(
      organizerId,
      user.id,
      ticketId,
      waiverId,
      dto,
    );
  }
}

/** No login: a buyer reads the waiver text before paying. Only active waivers of published, non-private events. */
@Controller('events/:eventId/waivers')
@UseGuards(PublicThrottleGuard)
export class PublicWaiversController {
  constructor(private readonly waivers: WaiversService) {}

  @Get()
  list(@Param('eventId', ParseUUIDPipe) eventId: string) {
    return this.waivers.publicForEvent(eventId);
  }
}
