import {
  Body,
  Controller,
  Get,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Put,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../auth/current-user.decorator';
import { SupabaseAuthGuard } from '../../auth/supabase-auth.guard';
import type { AuthUser } from '../../auth/supabase-auth.guard';
import { OrganiserManagerGuard } from '../organiser.guard';
import { RequirePermission } from '../permissions';
import {
  DivisionsDto,
  FeesDto,
  FormDto,
  LandingDto,
  NumberSchemeDto,
  SettingsDto,
  SurveyDto,
  TabsDto,
  TicketDesignDto,
} from './dto/event-config.dto';
import { EventConfigService } from './event-config.service';

enum SurveyPhase {
  pre = 'pre',
  post = 'post',
}

@Controller('organiser/:organizerId/events/:eventId')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class EventConfigController {
  constructor(private readonly config: EventConfigService) {}

  @RequirePermission('settings.read')
  @Get('settings')
  getSettings(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
  ) {
    return this.config.getSettings(o, e);
  }

  @RequirePermission('settings.write')
  @Put('settings')
  putSettings(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: SettingsDto,
  ) {
    return this.config.putSettings(o, e, user.id, dto);
  }

  @RequirePermission('settings.read')
  @Get('fees')
  getFees(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
  ) {
    return this.config.getFees(o, e);
  }

  @RequirePermission('settings.write')
  @Put('fees')
  putFees(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: FeesDto,
  ) {
    return this.config.putFees(o, e, user.id, dto);
  }

  @RequirePermission('settings.read')
  @Get('tabs')
  getTabs(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
  ) {
    return this.config.getTabs(o, e);
  }

  @RequirePermission('settings.write')
  @Put('tabs')
  putTabs(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: TabsDto,
  ) {
    return this.config.putTabs(o, e, user.id, dto);
  }

  @RequirePermission('settings.read')
  @Get('surveys/:phase')
  getSurvey(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
    @Param('phase', new ParseEnumPipe(SurveyPhase)) phase: SurveyPhase,
  ) {
    return this.config.getSurvey(o, e, phase);
  }

  @RequirePermission('settings.write')
  @Put('surveys/:phase')
  putSurvey(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
    @Param('phase', new ParseEnumPipe(SurveyPhase)) phase: SurveyPhase,
    @CurrentUser() user: AuthUser,
    @Body() dto: SurveyDto,
  ) {
    return this.config.putSurvey(o, e, user.id, phase, dto);
  }

  @RequirePermission('settings.read')
  @Get('divisions')
  getDivisions(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
  ) {
    return this.config.getDivisions(o, e);
  }

  @RequirePermission('settings.write')
  @Put('divisions')
  putDivisions(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: DivisionsDto,
  ) {
    return this.config.putDivisions(o, e, user.id, dto);
  }

  @RequirePermission('settings.read')
  @Get('ticket-design')
  getTicketDesign(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
  ) {
    return this.config.getTicketDesign(o, e);
  }

  @RequirePermission('settings.write')
  @Put('ticket-design')
  putTicketDesign(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: TicketDesignDto,
  ) {
    return this.config.putTicketDesign(o, e, user.id, dto);
  }

  @RequirePermission('settings.read')
  @Get('number-scheme')
  getNumberScheme(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
  ) {
    return this.config.getNumberScheme(o, e);
  }

  @RequirePermission('settings.write')
  @Put('number-scheme')
  putNumberScheme(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: NumberSchemeDto,
  ) {
    return this.config.putNumberScheme(o, e, user.id, dto);
  }

  @RequirePermission('settings.read')
  @Get('form')
  getForm(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
  ) {
    return this.config.getForm(o, e);
  }

  @RequirePermission('settings.write')
  @Put('form')
  putForm(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: FormDto,
  ) {
    return this.config.putForm(o, e, user.id, dto);
  }

  /** Ratings and short comments participants left after booking. Read only; no personal details. */
  @RequirePermission('events.read')
  @Get('feedback')
  getFeedback(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
  ) {
    return this.config.getFeedback(o, e);
  }

  /** Landing page template and customisation (GA-074). Needs events.read to see it, events.write to change it. */
  @RequirePermission('events.read')
  @Get('landing')
  getLanding(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
  ) {
    return this.config.getLanding(o, e);
  }

  @RequirePermission('events.write')
  @Put('landing')
  putLanding(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: LandingDto,
  ) {
    return this.config.putLanding(o, e, user.id, dto);
  }

  /** A/B test totals of this event's landing page. */
  @RequirePermission('events.read')
  @Get('landing/results')
  getLandingResults(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
  ) {
    return this.config.getLandingResults(o, e);
  }
}

/** The default landing page style for every event of one organiser (GA-074 phase 2). */
@Controller('organiser/:organizerId')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class LandingDefaultsController {
  constructor(private readonly config: EventConfigService) {}

  @RequirePermission('events.read')
  @Get('landing-defaults')
  getDefaults(@Param('organizerId', ParseUUIDPipe) o: string) {
    return this.config.getLandingDefaults(o);
  }

  @RequirePermission('events.write')
  @Put('landing-defaults')
  putDefaults(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: LandingDto,
  ) {
    return this.config.putLandingDefaults(o, user.id, dto);
  }
}
