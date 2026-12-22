import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../auth/current-user.decorator';
import { SupabaseAuthGuard } from '../../auth/supabase-auth.guard';
import type { AuthUser } from '../../auth/supabase-auth.guard';
import { OrganiserManagerGuard } from '../organiser.guard';
import { RequirePermission } from '../permissions';
import {
  CreateWhatsappTemplateDto,
  UpdateWhatsappTemplateDto,
} from './dto/whatsapp-template.dto';
import { WhatsappTemplatesService } from './whatsapp-templates.service';

/** Drafts only. Nothing is sent and nothing is submitted to Meta; see WhatsappTemplatesService. */
@Controller('organiser/:organizerId/whatsapp-templates')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class WhatsappTemplatesController {
  constructor(private readonly templates: WhatsappTemplatesService) {}

  @RequirePermission('communications.read')
  @Get()
  list(@Param('organizerId', ParseUUIDPipe) organizerId: string) {
    return this.templates.list(organizerId);
  }

  @RequirePermission('communications.send')
  @Post()
  create(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateWhatsappTemplateDto,
  ) {
    return this.templates.create(organizerId, user.id, dto);
  }

  @RequirePermission('communications.send')
  @Patch(':id')
  update(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateWhatsappTemplateDto,
  ) {
    return this.templates.update(organizerId, user.id, id, dto);
  }

  @RequirePermission('communications.send')
  @Delete(':id')
  @HttpCode(200)
  remove(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.templates.remove(organizerId, user.id, id);
  }
}
