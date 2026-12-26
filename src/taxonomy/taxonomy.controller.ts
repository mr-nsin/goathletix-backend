import { Controller, Get, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { PUBLIC_READS_PER_MINUTE } from '../common/throttle/public-throttle.module';
import { PublicThrottleGuard } from '../common/throttle/public-throttle.guard';
import { TaxonomyService } from './taxonomy.service';

@Controller('taxonomy')
@UseGuards(PublicThrottleGuard)
@Throttle({ default: { limit: PUBLIC_READS_PER_MINUTE, ttl: 60_000 } })
export class TaxonomyController {
  constructor(private readonly taxonomyService: TaxonomyService) {}

  @Get('sports')
  async findAllSports() {
    const data = await this.taxonomyService.findAllSports();
    return { data };
  }
}
