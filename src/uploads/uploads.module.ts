import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PublicThrottleModule } from '../common/throttle/public-throttle.module';
import { OrganiserManagerGuard } from '../organiser/organiser.guard';
import {
  GuestPhotoController,
  IdProofUploadController,
  OrganiserUploadsController,
} from './uploads.controller';
import { UploadsService } from './uploads.service';

@Module({
  imports: [AuthModule, PublicThrottleModule],
  controllers: [
    OrganiserUploadsController,
    GuestPhotoController,
    IdProofUploadController,
  ],
  providers: [UploadsService, OrganiserManagerGuard],
})
export class UploadsModule {}
