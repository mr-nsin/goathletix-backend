import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../../auth/supabase-auth.guard';
import { OrganiserManagerGuard } from '../organiser.guard';
import { RequirePermission } from '../permissions';
import { CreateWebhookDto, UpdateWebhookDto } from './webhooks.dto';
import { WebhooksService } from './webhooks.service';

@Controller('organiser/:organizerId/webhooks')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class WebhooksController {
  constructor(private readonly webhooks: WebhooksService) {}

  @Get()
  @RequirePermission('settings.read')
  @Header('Cache-Control', 'no-store')
  list(@Param('organizerId', ParseUUIDPipe) organizerId: string) {
    return this.webhooks.list(organizerId);
  }

  @Post()
  @RequirePermission('settings.write')
  @Header('Cache-Control', 'no-store')
  create(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Body() dto: CreateWebhookDto,
  ) {
    return this.webhooks.create(organizerId, dto);
  }

  @Patch(':webhookId')
  @RequirePermission('settings.write')
  update(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('webhookId', ParseUUIDPipe) webhookId: string,
    @Body() dto: UpdateWebhookDto,
  ) {
    return this.webhooks.update(organizerId, webhookId, dto);
  }

  @Delete(':webhookId')
  @RequirePermission('settings.write')
  remove(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('webhookId', ParseUUIDPipe) webhookId: string,
  ) {
    return this.webhooks.remove(organizerId, webhookId);
  }

  @Post(':webhookId/test')
  @HttpCode(200)
  @RequirePermission('settings.write')
  test(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('webhookId', ParseUUIDPipe) webhookId: string,
  ) {
    return this.webhooks.test(organizerId, webhookId);
  }

  @Get(':webhookId/deliveries')
  @RequirePermission('settings.read')
  @Header('Cache-Control', 'no-store')
  deliveries(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('webhookId', ParseUUIDPipe) webhookId: string,
  ) {
    return this.webhooks.deliveries(organizerId, webhookId);
  }
}
