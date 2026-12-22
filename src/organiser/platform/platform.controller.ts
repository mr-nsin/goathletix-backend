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
import { ApiKeysService } from './api-keys.service';
import { ParticipantHubService } from './participant-hub.service';
import { CreateApiKeyDto } from './platform.dto';

/**
 * Platform surface for one organiser: API keys (settings scope), participant hub (participants.read).
 * Integrations is a reference-only frontend page and has no routes here.
 */
@Controller('organiser/:organizerId')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class PlatformController {
  constructor(
    private readonly apiKeys: ApiKeysService,
    private readonly hub: ParticipantHubService,
  ) {}

  @Get('api-keys')
  @RequirePermission('settings.read')
  @Header('Cache-Control', 'no-store')
  listApiKeys(@Param('organizerId', ParseUUIDPipe) organizerId: string) {
    return this.apiKeys.list(organizerId);
  }

  @Post('api-keys')
  @RequirePermission('settings.write')
  createApiKey(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateApiKeyDto,
  ) {
    return this.apiKeys.create(organizerId, user.id, dto);
  }

  @Post('api-keys/:keyId/revoke')
  @RequirePermission('settings.write')
  revokeApiKey(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('keyId', ParseUUIDPipe) keyId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.apiKeys.revoke(organizerId, user.id, keyId);
  }

  @Get('participant-hub/summary')
  @RequirePermission('participants.read')
  @Header('Cache-Control', 'no-store')
  participantHubSummary(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
  ) {
    return this.hub.summary(organizerId);
  }
}
