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
import { BrandingService } from './branding.service';
import { BrandingDto } from './dto/workspace.dto';

@Controller('organiser/:organizerId/branding')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class BrandingController {
  constructor(private readonly branding: BrandingService) {}

  @Get()
  @RequirePermission('settings.read')
  get(@Param('organizerId', ParseUUIDPipe) organizerId: string) {
    return this.branding.get(organizerId);
  }

  @Patch()
  @RequirePermission('settings.write')
  save(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: BrandingDto,
  ) {
    return this.branding.save(organizerId, user.id, dto);
  }
}
