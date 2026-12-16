import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { OrganiserManagerGuard } from '../organiser.guard';
import { OrganiserParticipantsService } from '../organiser-participants.service';
import { EventDayController } from './event-day.controller';
import { EventDayService } from './event-day.service';

@Module({
  imports: [AuthModule],
  controllers: [EventDayController],
  providers: [
    EventDayService,
    OrganiserManagerGuard,
    OrganiserParticipantsService,
  ],
})
export class EventDayModule {}
