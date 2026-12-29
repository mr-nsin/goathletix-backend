import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PublicThrottleModule } from '../common/throttle/public-throttle.module';
import { OrganiserManagerGuard } from '../organiser/organiser.guard';
import { LedgerService } from './ledger.service';
import {
  LedgerController,
  PaymentsController,
  RefundsController,
} from './payments.controller';
import { PaymentsService } from './payments.service';
import { RazorpayClient } from './razorpay.client';
import { RefundsService } from './refunds.service';

@Module({
  imports: [AuthModule, PublicThrottleModule],
  controllers: [PaymentsController, RefundsController, LedgerController],
  providers: [
    RazorpayClient,
    PaymentsService,
    RefundsService,
    LedgerService,
    OrganiserManagerGuard,
  ],
})
export class PaymentsModule {}
