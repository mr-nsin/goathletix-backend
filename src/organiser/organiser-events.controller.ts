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
import { CurrentUser } from '../auth/current-user.decorator';
import { SupabaseAuthGuard } from '../auth/supabase-auth.guard';
import type { AuthUser } from '../auth/supabase-auth.guard';
import { CreateEventDto, UpdateEventDto } from './dto/event.dto';
import { CancelEventDto, PostponeEventDto } from './dto/lifecycle.dto';
import { OrganiserEventLifecycleService } from './organiser-event-lifecycle.service';
import { OrganiserEventsService } from './organiser-events.service';
import { OrganiserManagerGuard } from './organiser.guard';
import { RequirePermission } from './permissions';

@Controller('organiser/:organizerId/events')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class OrganiserEventsController {
  constructor(
    private readonly events: OrganiserEventsService,
    private readonly lifecycle: OrganiserEventLifecycleService,
  ) {}

  @RequirePermission('events.read')
  @Get()
  list(@Param('organizerId', ParseUUIDPipe) organizerId: string) {
    return this.events.list(organizerId);
  }

  @RequirePermission('events.read')
  @Get(':eventId')
  get(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    return this.events.get(organizerId, eventId);
  }

  @RequirePermission('events.write')
  @Post()
  create(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateEventDto,
  ) {
    return this.events.create(organizerId, user.id, dto);
  }

  @RequirePermission('events.write')
  @Patch(':eventId')
  update(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateEventDto,
  ) {
    return this.events.update(organizerId, eventId, dto, user.id);
  }

  @RequirePermission('events.publish')
  @Post(':eventId/publish')
  @HttpCode(200)
  publish(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    return this.events.publish(organizerId, eventId);
  }

  @RequirePermission('events.publish')
  @Post(':eventId/unpublish')
  @HttpCode(200)
  unpublish(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.lifecycle.unpublish(organizerId, user.id, eventId);
  }

  @RequirePermission('events.publish')
  @Post(':eventId/pause-sales')
  @HttpCode(200)
  pauseSales(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.lifecycle.pauseSales(organizerId, user.id, eventId);
  }

  @RequirePermission('events.publish')
  @Post(':eventId/resume-sales')
  @HttpCode(200)
  resumeSales(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.lifecycle.resumeSales(organizerId, user.id, eventId);
  }

  @RequirePermission('events.publish')
  @Post(':eventId/cancel')
  @HttpCode(200)
  cancel(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CancelEventDto,
  ) {
    return this.lifecycle.cancel(organizerId, user.id, eventId, dto);
  }

  @RequirePermission('events.publish')
  @Post(':eventId/postpone')
  @HttpCode(200)
  postpone(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: PostponeEventDto,
  ) {
    return this.lifecycle.postpone(organizerId, user.id, eventId, dto);
  }

  @RequirePermission('events.write')
  @Post(':eventId/duplicate')
  duplicate(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.lifecycle.duplicate(organizerId, user.id, eventId);
  }

  @RequirePermission('events.write')
  @Delete(':eventId')
  remove(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.lifecycle.remove(organizerId, user.id, eventId);
  }
}
