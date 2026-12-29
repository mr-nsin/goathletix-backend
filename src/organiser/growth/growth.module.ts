import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { OrganiserManagerGuard } from '../organiser.guard';
import { PublicThrottleModule } from '../../common/throttle/public-throttle.module';
import { ClickTrackingService } from './click-tracking.service';
import { PublicClickController } from './click-tracking.controller';
import { GrowthController } from './growth.controller';
import { InsightsService } from './insights.service';
import { LuckyDrawService } from './lucky-draw.service';
import { TrackingLinksService } from './tracking-links.service';
import { TrafficService } from './traffic.service';

/** Insights, tracking links and lucky draw. Import this module in AppModule. */
@Module({
  imports: [AuthModule, PublicThrottleModule],
  controllers: [GrowthController, PublicClickController],
  providers: [
    InsightsService,
    ClickTrackingService,
    TrackingLinksService,
    LuckyDrawService,
    TrafficService,
    OrganiserManagerGuard,
  ],
})
export class GrowthModule {}
