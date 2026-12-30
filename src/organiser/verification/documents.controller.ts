import {
  Controller,
  Delete,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentUser } from '../../auth/current-user.decorator';
import {
  SupabaseAuthGuard,
  type AuthUser,
} from '../../auth/supabase-auth.guard';
import { MAX_IMAGE_BYTES } from '../../uploads/image';
import { OrganiserManagerGuard } from '../organiser.guard';
import { RequirePermission } from '../permissions';
import {
  OrganiserDocumentsService,
  type UploadedDocument,
} from './documents.service';

/** Verification documents. Adding, opening and removing are the owner's alone, like PAN and bank details. */
@Controller('organiser/:organizerId/verification/documents')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class OrganiserDocumentsController {
  constructor(private readonly documents: OrganiserDocumentsService) {}

  @RequirePermission('finance.read')
  @Get()
  list(@Param('organizerId', ParseUUIDPipe) organizerId: string) {
    return this.documents.list(organizerId);
  }

  @RequirePermission('bank.write')
  @Post(':kind')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 0 },
    }),
  )
  upload(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('kind') kind: string,
    @CurrentUser() user: AuthUser,
    @UploadedFile() file: UploadedDocument,
  ) {
    return this.documents.upload(organizerId, user.id, kind, file);
  }

  @RequirePermission('bank.write')
  @Get(':documentId/link')
  @Header('Cache-Control', 'no-store')
  link(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.documents.link(organizerId, user.id, documentId);
  }

  @RequirePermission('bank.write')
  @Delete(':documentId')
  remove(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.documents.remove(organizerId, user.id, documentId);
  }
}
