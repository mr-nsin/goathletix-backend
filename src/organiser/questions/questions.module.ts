import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { OrganiserManagerGuard } from '../organiser.guard';
import { QuestionsController } from './questions.controller';
import { QuestionsInboxService } from './questions.service';

@Module({
  imports: [AuthModule],
  controllers: [QuestionsController],
  providers: [QuestionsInboxService, OrganiserManagerGuard],
})
export class QuestionsModule {}
