import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { SellerCommerceService } from './seller-commerce.service';
import { SellerProductsService } from './seller-products.service';
import { SellerStoreController } from './seller-store.controller';
import { SellerController } from './seller.controller';
import { SellerManagerGuard } from './seller.guard';
import { SellerService } from './seller.service';

@Module({
  imports: [AuthModule],
  controllers: [SellerController, SellerStoreController],
  providers: [
    SellerService,
    SellerProductsService,
    SellerCommerceService,
    SellerManagerGuard,
  ],
  exports: [SellerManagerGuard],
})
export class SellerModule {}
