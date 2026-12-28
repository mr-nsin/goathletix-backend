import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { OrganiserManagerGuard } from '../organiser.guard';
import { HelpRequestsController } from './help.controller';
import { HelpRequestsService } from './help.service';

@Module({
  imports: [AuthModule],
  controllers: [HelpRequestsController],
  providers: [HelpRequestsService, OrganiserManagerGuard],
})
export class HelpModule {}
