import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import { SupabaseAuthGuard } from '../auth/supabase-auth.guard';
import type { AuthUser } from '../auth/supabase-auth.guard';
import {
  CreateProductDto,
  CreateVariantDto,
  ListProductsQueryDto,
  OverviewQueryDto,
  PageQueryDto,
  UpdateProductDto,
  UpdateProfileDto,
  UpdateVariantDto,
} from './dto/seller.dto';
import { SellerCommerceService } from './seller-commerce.service';
import { SellerProductsService } from './seller-products.service';
import { SellerManagerGuard } from './seller.guard';
import { RequireSellerPermission } from './seller.permissions';
import { SellerService } from './seller.service';
import { StockDto } from './dto/stock.dto';

/** Everything for one store. The guard proves the caller belongs to :sellerId before any handler runs. */
@Controller('seller/:sellerId')
@UseGuards(SupabaseAuthGuard, SellerManagerGuard)
export class SellerStoreController {
  constructor(
    private readonly seller: SellerService,
    private readonly products: SellerProductsService,
    private readonly commerce: SellerCommerceService,
  ) {}

  @RequireSellerPermission('profile.read')
  @Get('profile')
  profile(@Param('sellerId', ParseUUIDPipe) sellerId: string) {
    return this.seller.profile(sellerId);
  }

  @RequireSellerPermission('profile.write')
  @Patch('profile')
  updateProfile(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.seller.updateProfile(sellerId, user.id, dto);
  }

  @RequireSellerPermission('overview.read')
  @Get('overview')
  overview(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @Query() query: OverviewQueryDto,
  ) {
    return this.commerce.overview(sellerId, query.days);
  }

  @RequireSellerPermission('products.read')
  @Get('products')
  listProducts(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @Query() query: ListProductsQueryDto,
  ) {
    return this.products.list(sellerId, query);
  }

  @RequireSellerPermission('products.write')
  @Post('products')
  @HttpCode(201)
  createProduct(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateProductDto,
  ) {
    return this.products.create(sellerId, user.id, dto);
  }

  @RequireSellerPermission('products.read')
  @Get('products/:productId')
  getProduct(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
  ) {
    return this.products.get(sellerId, productId);
  }

  @RequireSellerPermission('products.write')
  @Patch('products/:productId')
  updateProduct(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateProductDto,
  ) {
    return this.products.update(sellerId, user.id, productId, dto);
  }

  @RequireSellerPermission('products.submit')
  @Post('products/:productId/submit')
  @HttpCode(200)
  submitProduct(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.products.submit(sellerId, user.id, productId);
  }

  @RequireSellerPermission('products.submit')
  @Post('products/:productId/archive')
  @HttpCode(200)
  archiveProduct(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.products.archive(sellerId, user.id, productId);
  }

  @RequireSellerPermission('products.read')
  @Get('products/:productId/variants')
  listVariants(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
  ) {
    return this.products.variants(sellerId, productId);
  }

  @RequireSellerPermission('products.write')
  @Post('products/:productId/variants')
  @HttpCode(201)
  createVariant(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateVariantDto,
  ) {
    return this.products.createVariant(sellerId, user.id, productId, dto);
  }

  // Declared before :variantId so "stock" is never read as an id (the id is a UUID pipe anyway).
  @RequireSellerPermission('inventory.write')
  @Patch('products/:productId/variants/:variantId/stock')
  updateStock(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Param('variantId', ParseUUIDPipe) variantId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: StockDto,
  ) {
    return this.products.updateVariant(
      sellerId,
      user.id,
      productId,
      variantId,
      dto,
    );
  }

  @RequireSellerPermission('products.write')
  @Patch('products/:productId/variants/:variantId')
  updateVariant(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Param('variantId', ParseUUIDPipe) variantId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateVariantDto,
  ) {
    return this.products.updateVariant(
      sellerId,
      user.id,
      productId,
      variantId,
      dto,
    );
  }

  @RequireSellerPermission('products.write')
  @Delete('products/:productId/variants/:variantId')
  deleteVariant(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Param('variantId', ParseUUIDPipe) variantId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.products.deleteVariant(sellerId, user.id, productId, variantId);
  }

  @RequireSellerPermission('orders.read')
  @Get('orders')
  orders(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @Query() query: PageQueryDto,
  ) {
    return this.commerce.orders(sellerId, query);
  }

  @RequireSellerPermission('returns.read')
  @Get('returns')
  returns(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @Query() query: PageQueryDto,
  ) {
    return this.commerce.returns(sellerId, query);
  }

  @RequireSellerPermission('reviews.read')
  @Get('reviews')
  reviews(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @Query() query: PageQueryDto,
  ) {
    return this.commerce.reviews(sellerId, query);
  }

  @RequireSellerPermission('payouts.read')
  @Get('payouts')
  payouts(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @Query() query: PageQueryDto,
  ) {
    return this.commerce.payouts(sellerId, query);
  }

  @RequireSellerPermission('team.read')
  @Get('team')
  team(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.commerce.team(sellerId, user.id);
  }
}
