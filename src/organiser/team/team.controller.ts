import {
  Body,
  Controller,
  HttpCode,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { PublicThrottleGuard } from '../../common/throttle/public-throttle.guard';
import { CurrentUser } from '../../auth/current-user.decorator';
import {
  SupabaseAuthGuard,
  type AuthUser,
} from '../../auth/supabase-auth.guard';
import { OrganiserManagerGuard } from '../organiser.guard';
import { RequirePermission } from '../permissions';
import { InviteMemberDto, UpdateMemberDto } from './dto/team.dto';
import { AcceptInvitationDto } from './dto/invitation.dto';
import { InvitationsService } from './invitations.service';
import { TeamService } from './team.service';

@Controller('organiser/:organizerId/team')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class TeamController {
  constructor(private readonly team: TeamService) {}

  @RequirePermission('team.read')
  @Get()
  list(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.team.list(organizerId, user.id);
  }

  @RequirePermission('team.manage')
  @Get('invitations')
  listInvitations(@Param('organizerId', ParseUUIDPipe) organizerId: string) {
    return this.team.listInvitations(organizerId);
  }

  @RequirePermission('team.manage')
  @Delete('invitations/:invitationId')
  revokeInvitation(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('invitationId', ParseUUIDPipe) invitationId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.team.revokeInvitation(organizerId, user.id, invitationId);
  }

  @RequirePermission('team.manage')
  @Post('invitations')
  invite(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: InviteMemberDto,
  ) {
    return this.team.invite(organizerId, user.id, dto);
  }

  @RequirePermission('team.manage')
  @Patch(':memberId')
  update(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateMemberDto,
  ) {
    return this.team.update(organizerId, user.id, memberId, dto);
  }

  @RequirePermission('team.manage')
  @Delete(':memberId')
  deactivate(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.team.deactivate(organizerId, user.id, memberId);
  }
}

/**
 * Any signed-in person may accept an invitation addressed to their email. Rate limited like the other
 * public routes (30 a minute per client) so tokens cannot be guessed.
 */
@Controller('organiser/invitations')
@UseGuards(PublicThrottleGuard, SupabaseAuthGuard)
export class InvitationAcceptController {
  constructor(private readonly invitations: InvitationsService) {}

  @Post('accept')
  @HttpCode(200)
  accept(@CurrentUser() user: AuthUser, @Body() dto: AcceptInvitationDto) {
    return this.invitations.accept(user, dto.token);
  }
}
