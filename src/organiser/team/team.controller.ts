import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../auth/current-user.decorator';
import {
  SupabaseAuthGuard,
  type AuthUser,
} from '../../auth/supabase-auth.guard';
import { OrganiserManagerGuard } from '../organiser.guard';
import { InviteMemberDto, UpdateMemberDto } from './dto/team.dto';
import { TeamService } from './team.service';

@Controller('organiser/:organizerId/team')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class TeamController {
  constructor(private readonly team: TeamService) {}

  @Get()
  list(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.team.list(organizerId, user.id);
  }

  @Post('invitations')
  invite(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: InviteMemberDto,
  ) {
    return this.team.invite(organizerId, user.id, dto);
  }

  @Patch(':memberId')
  update(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateMemberDto,
  ) {
    return this.team.update(organizerId, user.id, memberId, dto);
  }

  @Delete(':memberId')
  deactivate(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.team.deactivate(organizerId, user.id, memberId);
  }
}
