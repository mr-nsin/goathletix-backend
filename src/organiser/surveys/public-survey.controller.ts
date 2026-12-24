import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { PublicThrottleGuard } from '../../common/throttle/public-throttle.guard';
import { SurveyResponseDto } from './surveys.dto';
import { SurveysService } from './surveys.service';

/** The post-event survey opened from a private link. The token is the only proof; rate limited. */
@Controller('public/surveys')
@UseGuards(PublicThrottleGuard)
export class PublicSurveyController {
  constructor(private readonly surveys: SurveysService) {}

  @Get(':token')
  @Header('Cache-Control', 'no-store')
  view(@Param('token') token: string) {
    return this.surveys.publicSurvey(token);
  }

  @Post(':token')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  submit(@Param('token') token: string, @Body() dto: SurveyResponseDto) {
    return this.surveys.submit(token, dto.answers);
  }
}
