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
import {
  DivisionsDto,
  FeesDto,
  FormDto,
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

  @Get('settings')
  getSettings(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
  ) {
    return this.config.getSettings(o, e);
  }

  @Put('settings')
  putSettings(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: SettingsDto,
  ) {
    return this.config.putSettings(o, e, user.id, dto);
  }

  @Get('fees')
  getFees(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
  ) {
    return this.config.getFees(o, e);
  }

  @Put('fees')
  putFees(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: FeesDto,
  ) {
    return this.config.putFees(o, e, user.id, dto);
  }

  @Get('tabs')
  getTabs(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
  ) {
    return this.config.getTabs(o, e);
  }

  @Put('tabs')
  putTabs(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: TabsDto,
  ) {
    return this.config.putTabs(o, e, user.id, dto);
  }

  @Get('surveys/:phase')
  getSurvey(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
    @Param('phase', new ParseEnumPipe(SurveyPhase)) phase: SurveyPhase,
  ) {
    return this.config.getSurvey(o, e, phase);
  }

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

  @Get('divisions')
  getDivisions(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
  ) {
    return this.config.getDivisions(o, e);
  }

  @Put('divisions')
  putDivisions(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: DivisionsDto,
  ) {
    return this.config.putDivisions(o, e, user.id, dto);
  }

  @Get('ticket-design')
  getTicketDesign(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
  ) {
    return this.config.getTicketDesign(o, e);
  }

  @Put('ticket-design')
  putTicketDesign(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: TicketDesignDto,
  ) {
    return this.config.putTicketDesign(o, e, user.id, dto);
  }

  @Get('number-scheme')
  getNumberScheme(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
  ) {
    return this.config.getNumberScheme(o, e);
  }

  @Put('number-scheme')
  putNumberScheme(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: NumberSchemeDto,
  ) {
    return this.config.putNumberScheme(o, e, user.id, dto);
  }

  @Get('form')
  getForm(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
  ) {
    return this.config.getForm(o, e);
  }

  @Put('form')
  putForm(
    @Param('organizerId', ParseUUIDPipe) o: string,
    @Param('eventId', ParseUUIDPipe) e: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: FormDto,
  ) {
    return this.config.putForm(o, e, user.id, dto);
  }
}
