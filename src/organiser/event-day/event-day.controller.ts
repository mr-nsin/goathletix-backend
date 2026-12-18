import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../auth/current-user.decorator';
import {
  SupabaseAuthGuard,
  type AuthUser,
} from '../../auth/supabase-auth.guard';
import { OrganiserManagerGuard } from '../organiser.guard';
import { RequirePermission } from '../permissions';
import { MarkDto, MarksQueryDto, PeopleQueryDto } from './dto/event-day.dto';
import { EventDayService } from './event-day.service';

@Controller('organiser/:organizerId/events/:eventId/event-day')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class EventDayController {
  constructor(private readonly eventDay: EventDayService) {}

  @Get('marks')
  @RequirePermission('checkin.read')
  marks(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Query() query: MarksQueryDto,
  ) {
    return this.eventDay.marks(organizerId, eventId, query);
  }

  @Post('marks')
  @RequirePermission('checkin.mark')
  mark(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: MarkDto,
  ) {
    return this.eventDay.mark(organizerId, eventId, user.id, dto);
  }

  @Get('people')
  @RequirePermission('checkin.read')
  people(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Query() query: PeopleQueryDto,
  ) {
    return this.eventDay.people(organizerId, eventId, query);
  }

  @Get('history/:ticketId')
  @RequirePermission('checkin.read')
  history(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
  ) {
    return this.eventDay.history(organizerId, eventId, ticketId);
  }
}
