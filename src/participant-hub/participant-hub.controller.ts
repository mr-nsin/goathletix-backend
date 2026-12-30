import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { PublicThrottleGuard } from '../common/throttle/public-throttle.guard';
import { HubCodeDto, HubUpdateDto, HubVerifyDto } from './participant-hub.dto';
import { ParticipantSelfService } from './participant-hub.service';

/** Public: participant self-service by email code. Rate limited per client; the service also limits per address. */
@Controller('participant-hub')
@UseGuards(PublicThrottleGuard)
export class ParticipantSelfServiceController {
  constructor(private readonly hub: ParticipantSelfService) {}

  @Post('code')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  code(@Body() dto: HubCodeDto) {
    return this.hub.requestCode(dto.email);
  }

  @Post('verify')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  verify(@Body() dto: HubVerifyDto) {
    return this.hub.verify(dto.email, dto.code);
  }

  @Get('entries')
  @Header('Cache-Control', 'no-store')
  entries(@Headers('authorization') authorization?: string) {
    return this.hub.entries(authorization);
  }

  @Post('entries/update')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  update(
    @Body() dto: HubUpdateDto,
    @Headers('authorization') authorization?: string,
  ) {
    return this.hub.update(authorization, dto);
  }

  @Post('sign-out')
  @HttpCode(200)
  signOut(@Headers('authorization') authorization?: string) {
    return this.hub.signOut(authorization);
  }
}
