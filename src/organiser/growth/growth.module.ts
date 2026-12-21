import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { OrganiserManagerGuard } from '../organiser.guard';
import { GrowthController } from './growth.controller';
import { InsightsService } from './insights.service';
import { LuckyDrawService } from './lucky-draw.service';
import { TrackingLinksService } from './tracking-links.service';

/** Insights, tracking links and lucky draw. Import this module in AppModule. */
@Module({
  imports: [AuthModule],
  controllers: [GrowthController],
  providers: [
    InsightsService,
    TrackingLinksService,
    LuckyDrawService,
    OrganiserManagerGuard,
  ],
})
export class GrowthModule {}
