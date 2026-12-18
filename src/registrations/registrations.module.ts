import { Module } from '@nestjs/common';
import { PublicThrottleModule } from '../common/throttle/public-throttle.module';
import {
  InternalKeyGuard,
  InternalRegistrationsController,
  RegistrationsController,
} from './registrations.controller';
import { RegistrationsService } from './registrations.service';

@Module({
  imports: [PublicThrottleModule],
  controllers: [RegistrationsController, InternalRegistrationsController],
  providers: [RegistrationsService, InternalKeyGuard],
  exports: [RegistrationsService],
})
export class RegistrationsModule {}
