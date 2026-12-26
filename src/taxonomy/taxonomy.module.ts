import { Module } from '@nestjs/common';
import { PublicThrottleModule } from '../common/throttle/public-throttle.module';
import { TaxonomyController } from './taxonomy.controller';
import { TaxonomyService } from './taxonomy.service';

@Module({
  imports: [PublicThrottleModule],
  controllers: [TaxonomyController],
  providers: [TaxonomyService],
})
export class TaxonomyModule {}
