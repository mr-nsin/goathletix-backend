import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { SupabaseAuthGuard } from '../../auth/supabase-auth.guard';
import { PUBLIC_READS_PER_MINUTE } from '../../common/throttle/public-throttle.module';
import { PublicThrottleGuard } from '../../common/throttle/public-throttle.guard';
import { OrganiserManagerGuard } from '../organiser.guard';
import { RequirePermission } from '../permissions';
import { SaveSeriesDto } from './series.dto';
import { SeriesService } from './series.service';

@Controller('organiser/:organizerId/series')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class SeriesController {
  constructor(private readonly series: SeriesService) {}

  @Get()
  @RequirePermission('events.read')
  @Header('Cache-Control', 'no-store')
  list(@Param('organizerId', ParseUUIDPipe) organizerId: string) {
    return this.series.list(organizerId);
  }

  @Post()
  @RequirePermission('events.write')
  create(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Body() dto: SaveSeriesDto,
  ) {
    return this.series.create(organizerId, dto);
  }

  @Put(':seriesId')
  @RequirePermission('events.write')
  update(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('seriesId', ParseUUIDPipe) seriesId: string,
    @Body() dto: SaveSeriesDto,
  ) {
    return this.series.update(organizerId, seriesId, dto);
  }

  @Delete(':seriesId')
  @RequirePermission('events.write')
  remove(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('seriesId', ParseUUIDPipe) seriesId: string,
  ) {
    return this.series.remove(organizerId, seriesId);
  }
}

/** Public: published public events only. */
@Controller('public/series')
@UseGuards(PublicThrottleGuard)
@Throttle({ default: { limit: PUBLIC_READS_PER_MINUTE, ttl: 60_000 } })
export class PublicSeriesController {
  constructor(private readonly series: SeriesService) {}

  @Get('events/:eventId')
  forEvent(@Param('eventId') eventId: string) {
    return this.series.forEvent(eventId);
  }

  @Get('organisers/:slug')
  forOrganiser(@Param('slug') slug: string) {
    return this.series.forOrganiser(slug);
  }
}
