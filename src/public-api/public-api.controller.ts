import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiKeyGuard, RequireScope, type ApiKeyRequest } from './api-key.guard';
import { PageQueryDto } from './public-api.dto';
import { PublicApiService } from './public-api.service';

/** Read-only API for organisers' own tools. GET only; the organiser is the one the API key belongs to. */
@Controller('v1')
@UseGuards(ApiKeyGuard)
export class PublicApiController {
  constructor(private readonly api: PublicApiService) {}

  @Get('events')
  @RequireScope('events.read')
  events(@Req() req: ApiKeyRequest, @Query() query: PageQueryDto) {
    return this.api.events(req.apiKey.organizerId, query.page, query.limit);
  }

  @Get('events/:eventId/results')
  @RequireScope('results.read')
  results(
    @Req() req: ApiKeyRequest,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Query() query: PageQueryDto,
  ) {
    return this.api.results(
      req.apiKey.organizerId,
      eventId,
      query.page,
      query.limit,
    );
  }

  @Get('events/:eventId/registrations')
  @RequireScope('participants.read')
  registrations(
    @Req() req: ApiKeyRequest,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Query() query: PageQueryDto,
  ) {
    return this.api.registrations(
      req.apiKey.organizerId,
      eventId,
      query.page,
      query.limit,
    );
  }
}
