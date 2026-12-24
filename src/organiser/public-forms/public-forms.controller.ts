import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../../auth/current-user.decorator';
import {
  SupabaseAuthGuard,
  type AuthUser,
} from '../../auth/supabase-auth.guard';
import { PublicThrottleGuard } from '../../common/throttle/public-throttle.guard';
import { OrganiserManagerGuard } from '../organiser.guard';
import { RequirePermission } from '../permissions';
import { FormReplyDto, SaveFormDto } from './public-forms.dto';
import { PublicFormsService } from './public-forms.service';

/** The organiser's volunteer, sponsor and feedback forms and their replies. */
@Controller('organiser/:organizerId/public-forms')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class PublicFormsController {
  constructor(private readonly forms: PublicFormsService) {}

  @Get()
  @RequirePermission('events.read')
  @Header('Cache-Control', 'no-store')
  list(@Param('organizerId', ParseUUIDPipe) organizerId: string) {
    return this.forms.list(organizerId);
  }

  @Put()
  @RequirePermission('events.write')
  save(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: SaveFormDto,
  ) {
    return this.forms.save(organizerId, user.id, dto);
  }

  @Get(':formId/replies')
  @RequirePermission('participants.read')
  @Header('Cache-Control', 'no-store')
  replies(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('formId', ParseUUIDPipe) formId: string,
  ) {
    return this.forms.replies(organizerId, formId);
  }

  @Post(':formId/replies/export')
  @HttpCode(200)
  @RequirePermission('participants.export')
  @Header('Cache-Control', 'no-store')
  exportReplies(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('formId', ParseUUIDPipe) formId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.forms.exportReplies(organizerId, user.id, formId);
  }
}

/** A public form page: read the form, send one reply. Rate limited; nothing personal is ever returned. */
@Controller('public/forms')
@UseGuards(PublicThrottleGuard)
export class PublicFormPageController {
  constructor(private readonly forms: PublicFormsService) {}

  @Get(':slug')
  view(@Param('slug') slug: string) {
    return this.forms.publicForm(slug);
  }

  @Post(':slug/replies')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  reply(@Param('slug') slug: string, @Body() dto: FormReplyDto) {
    return this.forms.reply(slug, dto);
  }
}
