import {
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../auth/current-user.decorator';
import {
  SupabaseAuthGuard,
  type AuthUser,
} from '../../auth/supabase-auth.guard';
import { OrganiserManagerGuard } from '../organiser.guard';
import { RequirePermission } from '../permissions';
import { SurveysService } from './surveys.service';

/** Survey answers and private post-event links of one event. */
@Controller('organiser/:organizerId/events/:eventId')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class SurveysController {
  constructor(private readonly surveys: SurveysService) {}

  @Get('survey-answers/pre')
  @RequirePermission('participants.read')
  @Header('Cache-Control', 'no-store')
  preAnswers(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    return this.surveys.preAnswers(organizerId, eventId);
  }

  @Get('survey-answers/post')
  @RequirePermission('participants.read')
  @Header('Cache-Control', 'no-store')
  postResponses(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    return this.surveys.postResponses(organizerId, eventId);
  }

  @Post('survey-answers/pre/export')
  @HttpCode(200)
  @RequirePermission('participants.export')
  @Header('Cache-Control', 'no-store')
  exportPre(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.surveys.exportAnswers(organizerId, eventId, user.id, 'pre');
  }

  @Post('survey-answers/post/export')
  @HttpCode(200)
  @RequirePermission('participants.export')
  @Header('Cache-Control', 'no-store')
  exportPost(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.surveys.exportAnswers(organizerId, eventId, user.id, 'post');
  }

  @Post('survey-links')
  @HttpCode(200)
  @RequirePermission('participants.export')
  @Header('Cache-Control', 'no-store')
  createLinks(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.surveys.createLinks(organizerId, eventId, user.id);
  }
}
