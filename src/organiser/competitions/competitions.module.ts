import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { PublicThrottleModule } from '../../common/throttle/public-throttle.module';
import { OrganiserManagerGuard } from '../organiser.guard';
import {
  MyTeamMembersController,
  GuestTeamMembersController,
  OrganiserCompetitionsController,
  PublicResultsController,
  PublicWaitlistController,
} from './competitions.controller';
import { ResultsService } from './results.service';
import { TeamMembersService } from './team-members.service';
import { WaitlistService } from './waitlist.service';

/** WP11 competitions pages: results, waitlist, team-member rosters. */
@Module({
  imports: [AuthModule, PublicThrottleModule],
  controllers: [
    OrganiserCompetitionsController,
    PublicWaitlistController,
    PublicResultsController,
    MyTeamMembersController,
    GuestTeamMembersController,
  ],
  providers: [
    ResultsService,
    WaitlistService,
    TeamMembersService,
    OrganiserManagerGuard,
  ],
  exports: [ResultsService, WaitlistService, TeamMembersService],
})
export class CompetitionsModule {}
