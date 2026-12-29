import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { PublicThrottleGuard } from '../../common/throttle/public-throttle.guard';
import { TrackClickDto, TrackExperimentDto } from './click-tracking.dto';
import { ClickTrackingService } from './click-tracking.service';
import { TrackTrafficDto } from './traffic.dto';
import { TrafficService } from './traffic.service';

/** No login, no cookie. Rate limited by PublicThrottleGuard (30 requests per minute per client). Always answers 204. */
@Controller('analytics')
@UseGuards(PublicThrottleGuard)
export class PublicClickController {
  constructor(
    private readonly clicks: ClickTrackingService,
    private readonly visits: TrafficService,
  ) {}

  @Post('clicks')
  @HttpCode(HttpStatus.NO_CONTENT)
  async track(@Body() dto: TrackClickDto): Promise<void> {
    await this.clicks.record(dto.eventId, dto.kind);
  }

  /** Event page traffic and sign-up funnel: a daily total by source. */
  @Post('traffic')
  @HttpCode(HttpStatus.NO_CONTENT)
  async traffic(@Body() dto: TrackTrafficDto): Promise<void> {
    await this.visits.record(dto);
  }

  /** Landing page A/B test (GA-074): one view or register click for version a or b. */
  @Post('experiments')
  @HttpCode(HttpStatus.NO_CONTENT)
  async experiment(@Body() dto: TrackExperimentDto): Promise<void> {
    await this.clicks.recordExperiment(dto.eventId, dto.variant, dto.kind);
  }
}
