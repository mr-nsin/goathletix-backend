import {
  Body,
  Controller,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { PublicThrottleGuard } from '../common/throttle/public-throttle.guard';
import { AskQuestionDto, FindTicketDto } from './dto';
import { FindTicketService } from './find-ticket.service';
import { AskOrganiserService } from './questions.service';

export const FINDS_PER_MINUTE = 5;
export const QUESTIONS_PER_MINUTE = 5;

/** Find my ticket: registration ID plus the matching email or mobile gives back the ticket page link only. */
@Controller('guest/find-ticket')
@UseGuards(PublicThrottleGuard)
export class FindTicketController {
  constructor(private readonly tickets: FindTicketService) {}

  @Post()
  @HttpCode(200)
  @Throttle({ default: { limit: FINDS_PER_MINUTE, ttl: 60_000 } })
  find(@Body() dto: FindTicketDto) {
    return this.tickets.find(dto.registrationId, dto.contact);
  }
}

/** "Ask the organiser" on an event page. */
@Controller('events/:eventId/questions')
@UseGuards(PublicThrottleGuard)
export class AskOrganiserController {
  constructor(private readonly questions: AskOrganiserService) {}

  @Post()
  @HttpCode(201)
  @Throttle({ default: { limit: QUESTIONS_PER_MINUTE, ttl: 60_000 } })
  ask(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() dto: AskQuestionDto,
  ) {
    return this.questions.ask(eventId, dto);
  }
}
