import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { PublicThrottleModule } from '../../common/throttle/public-throttle.module';
import { OrganiserManagerGuard } from '../organiser.guard';
import { PublicSurveyController } from './public-survey.controller';
import { SurveysController } from './surveys.controller';
import { SurveysService } from './surveys.service';

/** Survey answers, private post-event links and the public survey page. */
@Module({
  imports: [AuthModule, PublicThrottleModule],
  controllers: [SurveysController, PublicSurveyController],
  providers: [SurveysService, OrganiserManagerGuard],
})
export class SurveysModule {}
