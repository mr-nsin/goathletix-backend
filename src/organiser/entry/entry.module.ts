import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { PublicThrottleModule } from '../../common/throttle/public-throttle.module';
import { OrganiserManagerGuard } from '../organiser.guard';
import {
  EntryController,
  PublicApplicationController,
} from './entry.controller';
import { EntryService } from './entry.service';

@Module({
  imports: [AuthModule, PublicThrottleModule],
  controllers: [EntryController, PublicApplicationController],
  providers: [EntryService, OrganiserManagerGuard],
})
export class EntryModule {}
