import {
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../auth/current-user.decorator';
import {
  SupabaseAuthGuard,
  type AuthUser,
} from '../../auth/supabase-auth.guard';
import { OrganiserManagerGuard } from '../organiser.guard';
import { RequirePermission } from '../permissions';
import {
  ParticipantExportQueryDto,
  ReportPeriodQueryDto,
  SectionExportQueryDto,
} from './reports.dto';
import { ReportsService } from './reports.service';

/** Money and participant reports of the organiser's events (GA-071 WP7). Owner and admin only, like the siblings. */
@Controller('organiser/:organizerId')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('reports/summary')
  @RequirePermission('finance.read')
  @Header('Cache-Control', 'no-store')
  summary(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Query() query: ReportPeriodQueryDto,
  ) {
    return this.reports.summary(organizerId, query);
  }

  @Get('events/:eventId/reports/sales')
  @RequirePermission('finance.read')
  @Header('Cache-Control', 'no-store')
  sales(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Query() query: ReportPeriodQueryDto,
  ) {
    return this.reports.sales(organizerId, eventId, query);
  }

  @Get('reports/sections')
  @RequirePermission('finance.read')
  @Header('Cache-Control', 'no-store')
  sections(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Query() query: ReportPeriodQueryDto,
  ) {
    return this.reports.sections(organizerId, null, query);
  }

  @Get('reports/sections.csv')
  @RequirePermission('finance.read')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="report.csv"')
  @Header('Cache-Control', 'no-store')
  sectionsCsv(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @CurrentUser() user: AuthUser,
    @Query() query: SectionExportQueryDto,
  ) {
    const { section, ...period } = query;
    return this.reports.sectionExport(
      organizerId,
      null,
      user.id,
      section,
      period,
    );
  }

  @Get('events/:eventId/reports/sections')
  @RequirePermission('finance.read')
  @Header('Cache-Control', 'no-store')
  eventSections(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Query() query: ReportPeriodQueryDto,
  ) {
    return this.reports.sections(organizerId, eventId, query);
  }

  @Get('events/:eventId/reports/sections.csv')
  @RequirePermission('finance.read')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="report.csv"')
  @Header('Cache-Control', 'no-store')
  eventSectionsCsv(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthUser,
    @Query() query: SectionExportQueryDto,
  ) {
    const { section, ...period } = query;
    return this.reports.sectionExport(
      organizerId,
      eventId,
      user.id,
      section,
      period,
    );
  }

  @Get('events/:eventId/refunds-due')
  @RequirePermission('finance.read')
  @Header('Cache-Control', 'no-store')
  refundsDue(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    return this.reports.refundsDue(organizerId, eventId);
  }

  @Get('events/:eventId/reports/participants.csv')
  @RequirePermission('participants.export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="participants-full.csv"')
  @Header('Cache-Control', 'no-store')
  participantsCsv(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthUser,
    @Query() query: ParticipantExportQueryDto,
  ) {
    return this.reports.participantsCsv(organizerId, eventId, user.id, query);
  }
}
