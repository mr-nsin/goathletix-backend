import {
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
import { RecycleBinService } from './recycle-bin.service';

@Controller('organiser/:organizerId/recycle-bin')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class RecycleBinController {
  constructor(private readonly bin: RecycleBinService) {}

  @Get()
  @RequirePermission('events.read')
  list(@Param('organizerId', ParseUUIDPipe) organizerId: string) {
    return this.bin.list(organizerId);
  }

  @Post(':eventId/restore')
  @RequirePermission('events.write')
  restore(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.bin.restore(organizerId, user.id, eventId);
  }

  /** Erases a deleted draft that was never published and has no tickets. Anything else is refused. */
  @Delete(':eventId')
  @RequirePermission('events.write')
  purge(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.bin.purge(organizerId, user.id, eventId);
  }
}
