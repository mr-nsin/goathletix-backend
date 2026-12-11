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
import { CurrentUser } from '../auth/current-user.decorator';
import { SupabaseAuthGuard } from '../auth/supabase-auth.guard';
import type { AuthUser } from '../auth/supabase-auth.guard';
import { CreateEventDto, UpdateEventDto } from './dto/event.dto';
import { OrganiserEventsService } from './organiser-events.service';
import { OrganiserManagerGuard } from './organiser.guard';

@Controller('organiser/:organizerId/events')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class OrganiserEventsController {
  constructor(private readonly events: OrganiserEventsService) {}

  @Get()
  list(@Param('organizerId') organizerId: string) {
    return this.events.list(organizerId);
  }

  @Get(':eventId')
  get(
    @Param('organizerId') organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    return this.events.get(organizerId, eventId);
  }

  @Post()
  create(
    @Param('organizerId') organizerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateEventDto,
  ) {
    return this.events.create(organizerId, user.id, dto);
  }

  @Patch(':eventId')
  update(
    @Param('organizerId') organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() dto: UpdateEventDto,
  ) {
    return this.events.update(organizerId, eventId, dto);
  }

  @Post(':eventId/publish')
  @HttpCode(200)
  publish(
    @Param('organizerId') organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    return this.events.publish(organizerId, eventId);
  }
}
