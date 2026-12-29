import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { OrganiserManagerGuard } from '../organiser.guard';
import { ParticipantsAdminController } from './participants-admin.controller';
import { ParticipantsAdminService } from './participants-admin.service';
import { ImportHistoryService } from './import-history.service';

@Module({
  imports: [AuthModule],
  controllers: [ParticipantsAdminController],
  providers: [
    ParticipantsAdminService,
    ImportHistoryService,
    OrganiserManagerGuard,
  ],
})
export class ParticipantsAdminModule {}
