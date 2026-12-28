import {
  Body,
  Controller,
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
import { DeskWaiversService } from './desk-waivers.service';
import { DeskSignatureDto } from './dto/waiver.dto';

@Controller('organiser/:organizerId/events/:eventId/desk-waivers/:ticketId')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class DeskWaiversController {
  constructor(private readonly desk: DeskWaiversService) {}

  @RequirePermission('checkin.read')
  @Get()
  forTicket(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
  ) {
    return this.desk.forTicket(organizerId, eventId, ticketId);
  }

  @RequirePermission('checkin.mark')
  @Post(':waiverId')
  record(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Param('waiverId', ParseUUIDPipe) waiverId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: DeskSignatureDto,
  ) {
    return this.desk.record(
      organizerId,
      eventId,
      user.id,
      ticketId,
      waiverId,
      dto,
    );
  }
}
