import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../auth/current-user.decorator';
import {
  SupabaseAuthGuard,
  type AuthUser,
} from '../../auth/supabase-auth.guard';
import { OrganiserManagerGuard } from '../organiser.guard';
import { RequirePermission } from '../permissions';
import { HelpRequestDto } from './help.dto';
import { HelpRequestsService } from './help.service';

/** Asking for help changes nothing on the organiser, so anyone who can view settings may do it. */
@Controller('organiser/:organizerId/help-requests')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class HelpRequestsController {
  constructor(private readonly help: HelpRequestsService) {}

  @Get()
  @RequirePermission('settings.read')
  @Header('Cache-Control', 'no-store')
  list(@Param('organizerId', ParseUUIDPipe) organizerId: string) {
    return this.help.list(organizerId);
  }

  @Post()
  @RequirePermission('settings.read')
  create(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: HelpRequestDto,
  ) {
    return this.help.create(organizerId, user.id, dto);
  }
}
