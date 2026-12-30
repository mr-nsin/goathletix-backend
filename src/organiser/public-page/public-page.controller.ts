import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Put,
  UseGuards,
} from '@nestjs/common';
import { IsIn, IsObject, IsOptional } from 'class-validator';
import { CurrentUser } from '../../auth/current-user.decorator';
import {
  SupabaseAuthGuard,
  type AuthUser,
} from '../../auth/supabase-auth.guard';
import { OrganiserManagerGuard } from '../organiser.guard';
import { RequirePermission } from '../permissions';
import { PublicPageService } from './public-page.service';

export class SavePublicPageDto {
  @IsIn(['draft', 'publish', 'reset', 'discard'])
  action!: 'draft' | 'publish' | 'reset' | 'discard';
  /** Checked field by field in public-page.logic.ts. */
  @IsOptional() @IsObject() page?: Record<string, unknown>;
}

@Controller('organiser/:organizerId/public-page')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class PublicPageController {
  constructor(private readonly pages: PublicPageService) {}

  @Get()
  @RequirePermission('settings.read')
  get(@Param('organizerId', ParseUUIDPipe) organizerId: string) {
    return this.pages.get(organizerId);
  }

  @Put()
  @RequirePermission('settings.write')
  save(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: SavePublicPageDto,
  ) {
    return this.pages.save(organizerId, user.id, dto);
  }
}
