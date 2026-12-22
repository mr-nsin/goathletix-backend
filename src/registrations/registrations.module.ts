import { Module } from '@nestjs/common';
import { PublicThrottleModule } from '../common/throttle/public-throttle.module';
import { BookingFeedbackService } from './booking-feedback.service';
import {
  BookingFeedbackController,
  InternalKeyGuard,
  InternalRegistrationsController,
  RegistrationsController,
} from './registrations.controller';
import { ConfirmationStylesController } from '../confirmation-styles/confirmation-styles.controller';
import { RegistrationsService } from './registrations.service';

@Module({
  imports: [PublicThrottleModule],
  controllers: [
    RegistrationsController,
    BookingFeedbackController,
    InternalRegistrationsController,
    ConfirmationStylesController,
  ],
  providers: [RegistrationsService, BookingFeedbackService, InternalKeyGuard],
  exports: [RegistrationsService],
})
export class RegistrationsModule {}
