import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { IsISO8601 } from 'class-validator';
import { CurrentUser } from '../../auth/current-user.decorator';
import {
  SupabaseAuthGuard,
  type AuthUser,
} from '../../auth/supabase-auth.guard';
import { Audited } from '../../common/audit/audit-context';
import { OrganiserManagerGuard } from '../organiser.guard';
import { RequirePermission } from '../permissions';
import { NotificationsService } from './notifications.service';

export class MarkReadDto {
  @IsISO8601() before!: string;
}

/** Items carry participants' names, so they need the same permission as the participant list. */
@Controller('organiser/:organizerId/notifications')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @RequirePermission('participants.read')
  @Header('Cache-Control', 'no-store')
  list(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.notifications.list(organizerId, user.id);
  }

  /** A person's own read mark: not an organiser change, so it stays out of the audit log. */
  @Audited()
  @Post('read')
  @HttpCode(200)
  @RequirePermission('participants.read')
  read(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: MarkReadDto,
  ) {
    return this.notifications.markRead(organizerId, user.id, dto.before);
  }
}
