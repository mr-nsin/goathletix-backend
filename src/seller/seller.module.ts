import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PublicThrottleModule } from '../common/throttle/public-throttle.module';
import { PlatformStaffGuard } from '../staff/platform-staff.guard';
import { SellerCouponsService } from './seller-coupons.service';
import { SellerMailService } from './seller-mail.service';
import { SellerEngageService } from './seller-engage.service';
import { SellerOrdersService } from './seller-orders.service';
import { SellerTeamService } from './seller-team.service';
import { StaffSellersController } from './staff-sellers.controller';
import { StaffSellersService } from './staff-sellers.service';
import { SellerUploadsService } from './seller-uploads.service';
import { StockHoldScheduler } from './stock-hold.scheduler';
import { StockReservationService } from './stock-reservation.service';
import { ShopController, StoreController } from './store/store.controller';
import { StoreService } from './store/store.service';
import { SellerCommerceService } from './seller-commerce.service';
import { SellerProductsService } from './seller-products.service';
import { SellerStoreController } from './seller-store.controller';
import { SellerController } from './seller.controller';
import { SellerManagerGuard } from './seller.guard';
import { SellerService } from './seller.service';

@Module({
  imports: [AuthModule, PublicThrottleModule],
  controllers: [
    SellerController,
    SellerStoreController,
    StaffSellersController,
    StoreController,
    ShopController,
  ],
  providers: [
    SellerService,
    SellerMailService,
    SellerUploadsService,
    SellerProductsService,
    SellerCommerceService,
    SellerOrdersService,
    SellerCouponsService,
    SellerEngageService,
    SellerTeamService,
    StaffSellersService,
    StoreService,
    StockReservationService,
    StockHoldScheduler,
    SellerManagerGuard,
    PlatformStaffGuard,
  ],
  exports: [SellerManagerGuard, StockReservationService],
})
export class SellerModule {}
