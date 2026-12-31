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
import { CertificatesService } from './certificates.service';
import {
  CreateCertificateTemplateDto,
  IssueCertificatesDto,
  UpdateCertificateTemplateDto,
} from './dto/certificate.dto';
import { PublicThrottleGuard } from '../../common/throttle/public-throttle.guard';

@Controller('organiser/:organizerId')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class CertificatesController {
  constructor(private readonly certificates: CertificatesService) {}

  @RequirePermission('events.read')
  @Get('certificate-templates')
  list(@Param('organizerId', ParseUUIDPipe) organizerId: string) {
    return this.certificates.list(organizerId);
  }

  @RequirePermission('settings.write')
  @Post('certificate-templates')
  create(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateCertificateTemplateDto,
  ) {
    return this.certificates.create(organizerId, user.id, dto);
  }

  @RequirePermission('settings.write')
  @Patch('certificate-templates/:templateId')
  update(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('templateId', ParseUUIDPipe) templateId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateCertificateTemplateDto,
  ) {
    return this.certificates.update(organizerId, user.id, templateId, dto);
  }

  @RequirePermission('settings.write')
  @Delete('certificate-templates/:templateId')
  remove(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('templateId', ParseUUIDPipe) templateId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.certificates.remove(organizerId, user.id, templateId);
  }

  @RequirePermission('participants.write')
  @Post('events/:eventId/certificates/issue')
  @HttpCode(200)
  issue(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: IssueCertificatesDto,
  ) {
    return this.certificates.issue(organizerId, user.id, eventId, dto);
  }
}

/** No login. Rate limited by PublicThrottleGuard (30 requests per minute per client). */
@Controller('certificates')
@UseGuards(PublicThrottleGuard)
export class PublicCertificatesController {
  constructor(private readonly certificates: CertificatesService) {}

  @Get('verify/:code')
  verify(@Param('code') code: string) {
    return this.certificates.verify(code);
  }
}
