import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { OrganiserManagerGuard } from '../organiser.guard';
import { ApiKeysService } from './api-keys.service';
import { ParticipantHubService } from './participant-hub.service';
import { PlatformController } from './platform.controller';

/** Organiser platform surface: API keys and the participant hub summary. */
@Module({
  imports: [AuthModule],
  controllers: [PlatformController],
  providers: [ApiKeysService, ParticipantHubService, OrganiserManagerGuard],
  exports: [ApiKeysService],
})
export class PlatformModule {}
