import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { OrganiserManagerGuard } from '../organiser.guard';
import { BrandingController } from './branding.controller';
import { BrandingService } from './branding.service';
import { RecycleBinController } from './recycle-bin.controller';
import { RecycleBinService } from './recycle-bin.service';
import { TasksController } from './tasks.controller';
import { TasksService } from './tasks.service';
import { WarRoomController } from './war-room.controller';
import { WarRoomService } from './war-room.service';

/** Organiser workspace pages: war room, task manager, recycle bin, branding. */
@Module({
  imports: [AuthModule],
  controllers: [
    WarRoomController,
    TasksController,
    RecycleBinController,
    BrandingController,
  ],
  providers: [
    WarRoomService,
    TasksService,
    RecycleBinService,
    BrandingService,
    OrganiserManagerGuard,
  ],
})
export class WorkspaceModule {}
