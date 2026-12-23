import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { Audited } from '../../common/audit/audit-context';
import { CurrentUser } from '../../auth/current-user.decorator';
import {
  SupabaseAuthGuard,
  type AuthUser,
} from '../../auth/supabase-auth.guard';
import { PublicThrottleGuard } from '../../common/throttle/public-throttle.guard';
import { OrganiserManagerGuard } from '../organiser.guard';
import { RequirePermission } from '../permissions';
import { DomainsService } from './domains.service';
import { CreateDomainDto, ResolveDomainDto } from './dto';

/** Custom domains of one organiser: the same scopes as the other organiser settings. */
@Controller('organiser/:organizerId/domains')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class DomainsController {
  constructor(private readonly domains: DomainsService) {}

  @Get()
  @RequirePermission('settings.read')
  @Header('Cache-Control', 'no-store')
  list(@Param('organizerId', ParseUUIDPipe) organizerId: string) {
    return this.domains.list(organizerId);
  }

  @Post()
  @RequirePermission('settings.write')
  @Audited()
  add(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateDomainDto,
  ) {
    return this.domains.add(organizerId, user.id, dto);
  }

  @Post(':domainId/check')
  @HttpCode(200)
  @RequirePermission('settings.write')
  @Audited()
  check(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('domainId', ParseUUIDPipe) domainId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.domains.check(organizerId, user.id, domainId);
  }

  @Delete(':domainId')
  @RequirePermission('settings.write')
  @Audited()
  remove(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('domainId', ParseUUIDPipe) domainId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.domains.remove(organizerId, user.id, domainId);
  }
}

/**
 * Public lookups. The caller is normally the site's own server, one address for every custom host, so the
 * limit is higher than the usual public one; the proxy also caches.
 */
@Controller('domains')
@UseGuards(PublicThrottleGuard)
export class PublicDomainsController {
  constructor(private readonly domains: DomainsService) {}

  @Get('resolve')
  @Throttle({ default: { limit: 600, ttl: 60_000 } })
  async resolve(
    @Query() query: ResolveDomainDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    // Short cache for misses too; a successful answer replaces it below.
    res.setHeader('Cache-Control', 'public, max-age=30');
    const found = await this.domains.resolve(query.host, query.event);
    res.setHeader('Cache-Control', 'public, max-age=60');
    return found;
  }

  @Get('organisers')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Header('Cache-Control', 'public, max-age=3600')
  organiserSlugs() {
    return this.domains.organiserSlugs();
  }

  @Get('organisers/:slug')
  @Throttle({ default: { limit: 300, ttl: 60_000 } })
  @Header('Cache-Control', 'public, max-age=60')
  organiserPage(@Param('slug') slug: string) {
    return this.domains.organiserPage(slug);
  }
}
