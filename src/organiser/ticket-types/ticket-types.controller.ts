import {
  Body,
  Controller,
  Get,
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
  CreateTicketTypeDto,
  UpdateTicketTypeDto,
} from './dto/ticket-type.dto';
import { TicketTypesService } from './ticket-types.service';

@Controller('organiser/:organizerId/events/:eventId/ticket-types')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class TicketTypesController {
  constructor(private readonly types: TicketTypesService) {}

  @RequirePermission('events.read')
  @Get()
  list(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    return this.types.list(organizerId, eventId);
  }

  @RequirePermission('events.write')
  @Post()
  create(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateTicketTypeDto,
  ) {
    return this.types.create(organizerId, user.id, eventId, dto);
  }

  @RequirePermission('events.write')
  @Patch(':typeId')
  update(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('typeId', ParseUUIDPipe) typeId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateTicketTypeDto,
  ) {
    return this.types.update(organizerId, user.id, eventId, typeId, dto);
  }
}
