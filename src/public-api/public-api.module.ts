import { Module } from '@nestjs/common';
import { PlatformModule } from '../organiser/platform/platform.module';
import { ApiKeyGuard } from './api-key.guard';
import { PublicApiController } from './public-api.controller';
import { PublicApiService } from './public-api.service';

/** The read-only organiser API. */
@Module({
  imports: [PlatformModule],
  controllers: [PublicApiController],
  providers: [ApiKeyGuard, PublicApiService],
})
export class PublicApiModule {}
