import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { OrganiserEventsController } from './organiser-events.controller';
import { OrganiserEventLifecycleService } from './organiser-event-lifecycle.service';
import { OrganiserEventsService } from './organiser-events.service';
import { OrganiserController } from './organiser.controller';
import { OrganiserCouponsService } from './organiser-coupons.service';
import { OrganiserOpsController } from './organiser-ops.controller';
import { OrganiserParticipantsService } from './organiser-participants.service';
import { OrganiserManagerGuard } from './organiser.guard';
import { OrganiserService } from './organiser.service';
import { ReportsController } from './reports/reports.controller';
import { ReportsService } from './reports/reports.service';

@Module({
  imports: [AuthModule],
  controllers: [
    OrganiserController,
    OrganiserEventsController,
    OrganiserOpsController,
    ReportsController,
  ],
  providers: [
    OrganiserService,
    OrganiserEventsService,
    OrganiserEventLifecycleService,
    OrganiserParticipantsService,
    OrganiserCouponsService,
    ReportsService,
    OrganiserManagerGuard,
  ],
  exports: [OrganiserManagerGuard],
})
export class OrganiserModule {}
