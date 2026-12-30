import {
  HttpCode,
  Put,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../../auth/current-user.decorator';
import {
  SupabaseAuthGuard,
  type AuthUser,
} from '../../auth/supabase-auth.guard';
import { PublicThrottleGuard } from '../../common/throttle/public-throttle.guard';
import { OrganiserManagerGuard } from '../organiser.guard';
import { RequirePermission } from '../permissions';
import {
  AddTeamMemberDto,
  JoinWaitlistDto,
  ListResultsQueryDto,
  ListWaitlistQueryDto,
  UpdateResultDto,
  UpdateTeamMemberDto,
  UploadResultsDto,
  ResultVerificationDto,
  VerifyResultsDto,
} from './competitions.dto';
import { ResultsService } from './results.service';
import { TeamMembersService } from './team-members.service';
import { WaitlistService } from './waitlist.service';

/** Results, waitlist and team rosters for one organiser's events. */
@Controller('organiser/:organizerId/events/:eventId')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class OrganiserCompetitionsController {
  constructor(
    private readonly results: ResultsService,
    private readonly waitlist: WaitlistService,
    private readonly teams: TeamMembersService,
  ) {}

  // ---- Results -------------------------------------------------------

  @Get('results')
  @RequirePermission('participants.read')
  listResults(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Query() query: ListResultsQueryDto,
  ) {
    return this.results.list(organizerId, eventId, query);
  }

  @Post('results')
  @RequirePermission('participants.write')
  uploadResults(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UploadResultsDto,
  ) {
    return this.results.upload(organizerId, user.id, eventId, dto);
  }

  @Put('results/verification')
  @RequirePermission('participants.write')
  setVerification(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: ResultVerificationDto,
  ) {
    return this.results.setVerification(organizerId, user.id, eventId, dto.on);
  }

  @Post('results/verify')
  @HttpCode(200)
  @RequirePermission('participants.write')
  verifyResults(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: VerifyResultsDto,
  ) {
    return this.results.verify(
      organizerId,
      user.id,
      eventId,
      dto.ids,
      dto.verified,
    );
  }

  @Patch('results/:resultId')
  @RequirePermission('participants.write')
  updateResult(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('resultId', ParseUUIDPipe) resultId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateResultDto,
  ) {
    return this.results.update(organizerId, user.id, eventId, resultId, dto);
  }

  @Delete('results/:resultId')
  @RequirePermission('participants.write')
  deleteResult(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('resultId', ParseUUIDPipe) resultId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.results.remove(organizerId, user.id, eventId, resultId);
  }

  // ---- Waitlist ------------------------------------------------------

  @Get('waitlist')
  @RequirePermission('participants.read')
  listWaitlist(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Query() query: ListWaitlistQueryDto,
  ) {
    return this.waitlist.list(organizerId, eventId, query);
  }

  @Post('waitlist/:entryId/promote')
  @RequirePermission('participants.write')
  promoteWaitlist(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.waitlist.promote(organizerId, user.id, eventId, entryId);
  }

  @Post('waitlist/:entryId/cancel')
  @RequirePermission('participants.write')
  cancelWaitlist(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.waitlist.cancel(organizerId, user.id, eventId, entryId);
  }

  // ---- Team rosters --------------------------------------------------

  @Get('team-rosters')
  @RequirePermission('participants.read')
  teamRosters(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    return this.teams.listForOrganiser(organizerId, eventId);
  }

  @Patch('team-rosters/:memberId')
  @RequirePermission('participants.write')
  updateTeamMember(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateTeamMemberDto,
  ) {
    return this.teams.updateForOrganiser(
      organizerId,
      user.id,
      eventId,
      memberId,
      dto,
    );
  }
}

/** Public: a participant joins the waitlist for a full ticket type. Rate limited per IP. */
@Controller('events/:eventId/waitlist')
@UseGuards(PublicThrottleGuard)
export class PublicWaitlistController {
  constructor(private readonly waitlist: WaitlistService) {}

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  join(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() dto: JoinWaitlistDto,
  ) {
    return this.waitlist.join(eventId, dto);
  }
}

/** Public: finish-line results for a published event. Returns rows grouped by category. */
@Controller('events/:eventId/results')
@UseGuards(PublicThrottleGuard)
export class PublicResultsController {
  constructor(private readonly results: ResultsService) {}

  @Get()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  list(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Query('category') category?: string,
  ) {
    return this.results.listPublic(eventId, category);
  }
}

/** Participant side: team members on your own ticket. */
@Controller('me/tickets/:ticketId/team-members')
@UseGuards(SupabaseAuthGuard)
export class MyTeamMembersController {
  constructor(private readonly teams: TeamMembersService) {}

  @Get()
  list(
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.teams.listForOwner(user.id, ticketId);
  }

  @Post()
  add(
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: AddTeamMemberDto,
  ) {
    return this.teams.add(user.id, ticketId, dto);
  }

  @Delete(':memberId')
  remove(
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.teams.remove(user.id, ticketId, memberId);
  }
}

/** Team members through the private ticket link, for people without an account. */
@Controller('guest/tickets/:token/team-members')
@UseGuards(PublicThrottleGuard)
export class GuestTeamMembersController {
  constructor(private readonly teams: TeamMembersService) {}

  @Get()
  list(@Param('token') token: string) {
    return this.teams.listByToken(token);
  }

  @Post()
  add(@Param('token') token: string, @Body() dto: AddTeamMemberDto) {
    return this.teams.addByToken(token, dto);
  }

  @Delete(':memberId')
  remove(
    @Param('token') token: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
  ) {
    return this.teams.removeByToken(token, memberId);
  }
}
