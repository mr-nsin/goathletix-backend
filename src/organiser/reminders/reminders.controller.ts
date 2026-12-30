import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Put,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../auth/current-user.decorator';
import {
  SupabaseAuthGuard,
  type AuthUser,
} from '../../auth/supabase-auth.guard';
import { OrganiserManagerGuard } from '../organiser.guard';
import { RequirePermission } from '../permissions';
import { SaveRemindersDto } from './reminders.dto';
import { RemindersService } from './reminders.service';

@Controller('organiser/:organizerId/events/:eventId/reminders')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class RemindersController {
  constructor(private readonly reminders: RemindersService) {}

  @Get()
  @RequirePermission('communications.read')
  get(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    return this.reminders.get(organizerId, eventId);
  }

  @Put()
  @RequirePermission('communications.send')
  save(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: SaveRemindersDto,
  ) {
    return this.reminders.save(organizerId, eventId, user.id, dto);
  }
}
