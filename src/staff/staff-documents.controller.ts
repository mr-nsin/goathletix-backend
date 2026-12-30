import {
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import { SupabaseAuthGuard, type AuthUser } from '../auth/supabase-auth.guard';
import { OrganiserDocumentsService } from '../organiser/verification/documents.service';
import { PlatformStaffGuard } from './platform-staff.guard';

/** Opens a document listed by the KYC review. Each opening is audited. */
@Controller('staff/organisers/:orgId/documents')
@UseGuards(SupabaseAuthGuard, PlatformStaffGuard)
export class StaffDocumentsController {
  constructor(private readonly documents: OrganiserDocumentsService) {}

  @Get(':documentId/link')
  @Header('Cache-Control', 'no-store')
  link(
    @Param('orgId', ParseUUIDPipe) orgId: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.documents.link(orgId, user.id, documentId);
  }
}
