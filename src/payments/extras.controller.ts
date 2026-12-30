import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsUUID,
  Min,
} from 'class-validator';
import { PublicThrottleGuard } from '../common/throttle/public-throttle.guard';
import { ExtrasService } from './extras.service';

export class BuyExtraDto {
  @IsIn(['addon', 'upgrade']) kind!: 'addon' | 'upgrade';
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsUUID('all', { each: true })
  addon_ids?: string[];
  @IsOptional() @IsUUID() category_id?: string;
  /** What the buyer was shown: the server's own price must match it. */
  @IsInt() @Min(1) expected_total_inr!: number;
}

/** Possession of the ticket link is the key, as for the other guest ticket routes. */
@Controller('guest/tickets/:token/extras')
@UseGuards(PublicThrottleGuard)
export class GuestExtrasController {
  constructor(private readonly extras: ExtrasService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  offer(@Param('token') token: string) {
    return this.extras.offer(token);
  }

  @Post()
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  start(@Param('token') token: string, @Body() dto: BuyExtraDto) {
    return this.extras.start(token, dto);
  }
}
