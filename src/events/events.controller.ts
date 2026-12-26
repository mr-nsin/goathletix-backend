import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { PUBLIC_READS_PER_MINUTE } from '../common/throttle/public-throttle.module';
import { PublicThrottleGuard } from '../common/throttle/public-throttle.guard';
import { EventsService } from './events.service';
import { GetEventsQueryDto } from './dto/get-events-query.dto';

@Controller('events')
@UseGuards(PublicThrottleGuard)
@Throttle({ default: { limit: PUBLIC_READS_PER_MINUTE, ttl: 60_000 } })
export class EventsController {
  constructor(private readonly eventsService: EventsService) {}

  @Get()
  async findAll(@Query() query: GetEventsQueryDto) {
    return this.eventsService.findAll(query);
  }

  // Registered before ':id'. Express would not match '/events/x/details' against ':id' anyway
  // (a param does not span '/'), but keeping the more specific route first makes the intent explicit.
  @Get(':id/details')
  async findDetails(@Param('id') id: string) {
    return this.eventsService.findDetails(id);
  }

  @Get(':id')
  async findOne(@Param('id') id: string) {
    return this.eventsService.findOne(id);
  }
}
