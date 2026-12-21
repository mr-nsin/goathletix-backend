import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../../auth/supabase-auth.guard';
import { OrganiserManagerGuard } from '../organiser.guard';
import { RequirePermission } from '../permissions';
import { WarRoomService } from './war-room.service';

@Controller('organiser/:organizerId/events/:eventId/war-room')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class WarRoomController {
  constructor(private readonly warRoom: WarRoomService) {}

  /** One read-only snapshot for the live control view. Needs the same permission as the check-in list. */
  @Get()
  @RequirePermission('checkin.read')
  snapshot(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    return this.warRoom.snapshot(organizerId, eventId);
  }
}
