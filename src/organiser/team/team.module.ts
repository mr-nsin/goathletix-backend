import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { OrganiserManagerGuard } from '../organiser.guard';
import { PublicThrottleModule } from '../../common/throttle/public-throttle.module';
import { InvitationsService } from './invitations.service';
import { InvitationAcceptController, TeamController } from './team.controller';
import { TeamService } from './team.service';

@Module({
  imports: [AuthModule, PublicThrottleModule],
  controllers: [TeamController, InvitationAcceptController],
  providers: [TeamService, InvitationsService, OrganiserManagerGuard],
})
export class TeamModule {}
