import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { PublicThrottleModule } from '../../common/throttle/public-throttle.module';
import { OrganiserManagerGuard } from '../organiser.guard';
import {
  DiscountsController,
  PublicDiscountController,
} from './discounts.controller';
import { DiscountsService } from './discounts.service';

@Module({
  imports: [AuthModule, PublicThrottleModule],
  controllers: [DiscountsController, PublicDiscountController],
  providers: [DiscountsService, OrganiserManagerGuard],
})
export class DiscountsModule {}
