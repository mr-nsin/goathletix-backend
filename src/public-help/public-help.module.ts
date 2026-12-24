import { Module } from '@nestjs/common';
import { PublicThrottleModule } from '../common/throttle/public-throttle.module';
import {
  AskOrganiserController,
  FindTicketController,
} from './public-help.controller';
import { FindTicketService } from './find-ticket.service';
import { AskOrganiserService } from './questions.service';

@Module({
  imports: [PublicThrottleModule],
  controllers: [FindTicketController, AskOrganiserController],
  providers: [FindTicketService, AskOrganiserService],
})
export class PublicHelpModule {}
