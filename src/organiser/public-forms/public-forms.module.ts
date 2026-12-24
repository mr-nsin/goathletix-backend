import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { PublicThrottleModule } from '../../common/throttle/public-throttle.module';
import { OrganiserManagerGuard } from '../organiser.guard';
import {
  PublicFormPageController,
  PublicFormsController,
} from './public-forms.controller';
import { PublicFormsService } from './public-forms.service';

/** Public volunteer, sponsor and feedback forms. */
@Module({
  imports: [AuthModule, PublicThrottleModule],
  controllers: [PublicFormsController, PublicFormPageController],
  providers: [PublicFormsService, OrganiserManagerGuard],
})
export class PublicFormsModule {}
