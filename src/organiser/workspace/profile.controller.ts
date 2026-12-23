import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../auth/current-user.decorator';
import {
  SupabaseAuthGuard,
  type AuthUser,
} from '../../auth/supabase-auth.guard';
import { OrganiserManagerGuard } from '../organiser.guard';
import { RequirePermission } from '../permissions';
import { OrganiserProfileDto } from './dto/profile.dto';
import { ProfileService } from './profile.service';

/** Brand name, contact details and website (Settings). */
@Controller('organiser/:organizerId/profile')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class ProfileController {
  constructor(private readonly profile: ProfileService) {}

  @Get()
  @RequirePermission('settings.read')
  get(@Param('organizerId', ParseUUIDPipe) organizerId: string) {
    return this.profile.get(organizerId);
  }

  @Patch()
  @RequirePermission('settings.write')
  save(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: OrganiserProfileDto,
  ) {
    return this.profile.save(organizerId, user.id, dto);
  }
}
