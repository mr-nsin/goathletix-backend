import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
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
  CreateLinkDto,
  DrawListQueryDto,
  InsightsQueryDto,
  ListLinksQueryDto,
  RedrawDto,
  RunDrawDto,
  UpdateLinkDto,
} from './growth.dto';
import { InsightsService } from './insights.service';
import { LuckyDrawService } from './lucky-draw.service';
import { TrackingLinksService } from './tracking-links.service';
import { TrafficService } from './traffic.service';

/** Insights, tracking links (campaigns, affiliates, referrals) and the lucky draw of one organiser. */
@Controller('organiser/:organizerId')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class GrowthController {
  constructor(
    private readonly insights: InsightsService,
    private readonly links: TrackingLinksService,
    private readonly draws: LuckyDrawService,
    private readonly traffic: TrafficService,
  ) {}

  @Get('insights')
  @RequirePermission('finance.read')
  @Header('Cache-Control', 'no-store')
  insightsReport(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Query() query: InsightsQueryDto,
  ) {
    return this.insights.insights(organizerId, query);
  }

  @Get('traffic')
  @RequirePermission('finance.read')
  @Header('Cache-Control', 'no-store')
  trafficReport(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Query() query: InsightsQueryDto,
  ) {
    return this.traffic.report(organizerId, query);
  }

  @Get('tracking-links')
  @RequirePermission('finance.read')
  @Header('Cache-Control', 'no-store')
  listLinks(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Query() query: ListLinksQueryDto,
  ) {
    return this.links.list(organizerId, query);
  }

  @Post('tracking-links')
  @RequirePermission('coupons.write')
  createLink(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateLinkDto,
  ) {
    return this.links.create(organizerId, user.id, dto);
  }

  @Patch('tracking-links/:linkId')
  @RequirePermission('coupons.write')
  updateLink(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('linkId', ParseUUIDPipe) linkId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateLinkDto,
  ) {
    return this.links.update(organizerId, user.id, linkId, dto);
  }

  @Get('lucky-draws')
  @RequirePermission('participants.read')
  @Header('Cache-Control', 'no-store')
  listDraws(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Query() query: DrawListQueryDto,
  ) {
    return this.draws.list(organizerId, query);
  }

  @Post('lucky-draws')
  @RequirePermission('participants.write')
  runDraw(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: RunDrawDto,
  ) {
    return this.draws.run(organizerId, user.id, dto);
  }

  @Post('lucky-draws/:drawId/winners/:winnerId/redraw')
  @RequirePermission('participants.write')
  redrawWinner(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('drawId', ParseUUIDPipe) drawId: string,
    @Param('winnerId', ParseUUIDPipe) winnerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: RedrawDto,
  ) {
    return this.draws.redraw(organizerId, user.id, drawId, winnerId, dto);
  }

  @Get('lucky-draws/:drawId/winners.csv')
  @RequirePermission('participants.export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header(
    'Content-Disposition',
    'attachment; filename="lucky-draw-winners.csv"',
  )
  @Header('Cache-Control', 'no-store')
  winnersCsv(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('drawId', ParseUUIDPipe) drawId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.draws.winnersCsv(organizerId, user.id, drawId);
  }
}
