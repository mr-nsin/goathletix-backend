import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../auth/current-user.decorator';
import {
  SupabaseAuthGuard,
  type AuthUser,
} from '../../auth/supabase-auth.guard';
import { OrganiserManagerGuard } from '../organiser.guard';
import { RequirePermission } from '../permissions';
import { PostUpdateDto } from './event-updates.dto';
import { EventUpdatesService } from './event-updates.service';

@Controller('organiser/:organizerId/events/:eventId/updates')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class EventUpdatesController {
  constructor(private readonly updates: EventUpdatesService) {}

  @Get()
  @RequirePermission('events.read')
  list(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    return this.updates.list(organizerId, eventId);
  }

  @Post()
  @RequirePermission('events.write')
  post(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: PostUpdateDto,
  ) {
    return this.updates.post(organizerId, eventId, user.id, dto);
  }

  @Delete(':updateId')
  @RequirePermission('events.write')
  remove(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('updateId', ParseUUIDPipe) updateId: string,
  ) {
    return this.updates.remove(organizerId, eventId, updateId);
  }
}
