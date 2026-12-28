import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { SupabaseAuthGuard } from '../../auth/supabase-auth.guard';
import { PUBLIC_READS_PER_MINUTE } from '../../common/throttle/public-throttle.module';
import { PublicThrottleGuard } from '../../common/throttle/public-throttle.guard';
import { OrganiserManagerGuard } from '../organiser.guard';
import { RequirePermission } from '../permissions';
import { BibLinksDto, GalleriesDto } from './race-photos.dto';
import { RacePhotosService } from './race-photos.service';

@Controller('organiser/:organizerId/events/:eventId/photo-links')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class RacePhotosController {
  constructor(private readonly photos: RacePhotosService) {}

  @Get()
  @RequirePermission('events.read')
  @Header('Cache-Control', 'no-store')
  get(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    return this.photos.get(organizerId, eventId);
  }

  @Put('galleries')
  @RequirePermission('events.write')
  saveGalleries(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() dto: GalleriesDto,
  ) {
    return this.photos.saveGalleries(organizerId, eventId, dto);
  }

  @Post('bibs')
  @HttpCode(200)
  @RequirePermission('events.write')
  addBibLinks(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() dto: BibLinksDto,
  ) {
    return this.photos.addBibLinks(organizerId, eventId, dto);
  }

  @Delete('bibs')
  @RequirePermission('events.write')
  clearBibLinks(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    return this.photos.clearBibLinks(organizerId, eventId);
  }
}

@Controller('public/photos')
@UseGuards(PublicThrottleGuard)
@Throttle({ default: { limit: PUBLIC_READS_PER_MINUTE, ttl: 60_000 } })
export class PublicRacePhotosController {
  constructor(private readonly photos: RacePhotosService) {}

  @Get('events/:eventId')
  view(@Param('eventId') eventId: string, @Query('bib') bib?: string) {
    return this.photos.publicPhotos(eventId, bib);
  }
}
