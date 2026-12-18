import {
  Body,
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
import {
  ImportParticipantsDto,
  ManualParticipantDto,
} from './dto/participants-admin.dto';
import { ParticipantsAdminService } from './participants-admin.service';

/** Manual add, bulk import and CSV export for one event of the organiser. */
@Controller('organiser/:organizerId/events/:eventId/participants')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class ParticipantsAdminController {
  constructor(private readonly participants: ParticipantsAdminService) {}

  @RequirePermission('participants.write')
  @Post()
  add(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: ManualParticipantDto,
  ) {
    return this.participants.addManual(organizerId, eventId, user.id, dto);
  }

  @RequirePermission('participants.write')
  @Post('import')
  @HttpCode(200)
  import(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: ImportParticipantsDto,
  ) {
    return this.participants.importRows(organizerId, eventId, user.id, dto);
  }

  @Get('export')
  @RequirePermission('participants.export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="participants.csv"')
  @Header('Cache-Control', 'no-store')
  export(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.participants.exportCsv(organizerId, eventId, user.id);
  }
}
