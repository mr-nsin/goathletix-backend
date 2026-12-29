import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../../auth/current-user.decorator';
import { SupabaseAuthGuard } from '../../auth/supabase-auth.guard';
import type { AuthUser } from '../../auth/supabase-auth.guard';
import { PublicThrottleGuard } from '../../common/throttle/public-throttle.guard';
import { PUBLIC_READS_PER_MINUTE } from '../../common/throttle/public-throttle.module';
import { AskDto, ShopQueryDto, TrackDto } from '../dto/seller-ops.dto';
import { StoreService } from './store.service';

/** The public catalogue across every approved store. */
@Controller('shop')
@UseGuards(PublicThrottleGuard)
export class ShopController {
  constructor(private readonly stores: StoreService) {}

  @Get('products')
  @Throttle({ default: { limit: PUBLIC_READS_PER_MINUTE, ttl: 60_000 } })
  products(@Query() query: ShopQueryDto) {
    return this.stores.shop(query);
  }
}

/** Public store pages. */
@Controller('stores/:slug')
@UseGuards(PublicThrottleGuard)
export class StoreController {
  constructor(private readonly stores: StoreService) {}

  @Get()
  @Throttle({ default: { limit: PUBLIC_READS_PER_MINUTE, ttl: 60_000 } })
  store(@Param('slug') slug: string) {
    return this.stores.store(slug);
  }

  @Get('products/:productSlug')
  @Throttle({ default: { limit: PUBLIC_READS_PER_MINUTE, ttl: 60_000 } })
  product(
    @Param('slug') slug: string,
    @Param('productSlug') productSlug: string,
  ) {
    return this.stores.product(slug, productSlug);
  }

  @Post('products/:productId/track')
  @HttpCode(200)
  track(
    @Param('slug') slug: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: TrackDto,
  ) {
    return this.stores.track(slug, productId, dto.metric);
  }

  @Post('products/:productId/questions')
  @HttpCode(200)
  @UseGuards(SupabaseAuthGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  ask(
    @Param('slug') slug: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: AskDto,
  ) {
    return this.stores.ask(slug, productId, user.id, dto.question);
  }
}
