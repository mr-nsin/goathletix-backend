import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PublicThrottleModule } from '../common/throttle/public-throttle.module';
import { OrganiserManagerGuard } from './organiser.guard';
import { EventUpdatesController } from './event-updates/event-updates.controller';
import { EventUpdatesService } from './event-updates/event-updates.service';
import {
  PublicRacePhotosController,
  RacePhotosController,
} from './race-photos/race-photos.controller';
import { RacePhotosService } from './race-photos/race-photos.service';
import {
  PublicSeriesController,
  SeriesController,
} from './series/series.controller';
import { SeriesService } from './series/series.service';
import { WebhooksController } from './webhooks/webhooks.controller';
import { WebhookDispatcher } from './webhooks/webhooks.dispatcher';
import { WebhooksService } from './webhooks/webhooks.service';

/** GA-077: webhooks, event series and race photo links. */
@Module({
  imports: [AuthModule, PublicThrottleModule],
  controllers: [
    WebhooksController,
    SeriesController,
    PublicSeriesController,
    RacePhotosController,
    PublicRacePhotosController,
    EventUpdatesController,
  ],
  providers: [
    WebhooksService,
    WebhookDispatcher,
    SeriesService,
    RacePhotosService,
    EventUpdatesService,
    OrganiserManagerGuard,
  ],
})
export class ReachModule {}
