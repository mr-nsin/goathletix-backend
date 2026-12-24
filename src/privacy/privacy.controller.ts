import {
  Controller,
  Get,
  Header,
  HttpCode,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../auth/current-user.decorator';
import { SupabaseAuthGuard, type AuthUser } from '../auth/supabase-auth.guard';
import { PublicThrottleGuard } from '../common/throttle/public-throttle.guard';
import { PrivacyService } from './privacy.service';

/** The signed-in person's own data: export, and a request to delete the account. */
@Controller('me')
@UseGuards(PublicThrottleGuard, SupabaseAuthGuard)
export class PrivacyController {
  constructor(private readonly privacy: PrivacyService) {}

  @Get('data-export')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Header('Cache-Control', 'no-store')
  export(@CurrentUser() user: AuthUser) {
    return this.privacy.export(user);
  }

  @Get('deletion-request')
  @Header('Cache-Control', 'no-store')
  status(@CurrentUser() user: AuthUser) {
    return this.privacy.deletionStatus(user.id);
  }

  @Post('deletion-request')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  request(@CurrentUser() user: AuthUser) {
    return this.privacy.requestDeletion(user.id);
  }
}
