import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { OrganiserManagerGuard } from '../organiser.guard';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

@Module({
  imports: [AuthModule],
  controllers: [NotificationsController],
  providers: [NotificationsService, OrganiserManagerGuard],
})
export class NotificationsModule {}
