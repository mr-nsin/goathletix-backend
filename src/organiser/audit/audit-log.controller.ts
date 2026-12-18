import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../../auth/supabase-auth.guard';
import { OrganiserManagerGuard } from '../organiser.guard';
import { RequirePermission } from '../permissions';
import { AuditLogService } from './audit-log.service';
import { AuditLogQueryDto } from './dto/audit-query.dto';

@Controller('organiser/:organizerId/audit-log')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class AuditLogController {
  constructor(private readonly audit: AuditLogService) {}

  @RequirePermission('audit.read')
  @Get()
  list(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Query() query: AuditLogQueryDto,
  ) {
    return this.audit.list(organizerId, query);
  }
}
