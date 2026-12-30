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
  Put,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { MAX_IMAGE_BYTES } from '../uploads/image';
import type { UploadedImage } from '../uploads/uploads.service';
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
import {
  AnswerDto,
  CancelOrderDto,
  CreateCouponDto,
  DaysQueryDto,
  HelpDto,
  InviteSellerDto,
  KycDto,
  MemberRoleDto,
  OrderStatusDto,
  ReplyDto,
  ReturnDecisionDto,
  UpdateCouponDto,
} from './dto/seller-ops.dto';
import { SellerCouponsService } from './seller-coupons.service';
import { SellerEngageService } from './seller-engage.service';
import { SellerOrdersService } from './seller-orders.service';
import { SellerTeamService } from './seller-team.service';
import { SellerCommerceService } from './seller-commerce.service';
import { SellerProductsService } from './seller-products.service';
import { SellerManagerGuard } from './seller.guard';
import { RequireSellerPermission } from './seller.permissions';
import { SellerService } from './seller.service';
import {
  MAX_VIDEO_BYTES,
  SellerUploadsService,
} from './seller-uploads.service';
import { StockDto } from './dto/stock.dto';
import { SaveStorefrontDto } from './dto/storefront.dto';

/** Everything for one store. The guard proves the caller belongs to :sellerId before any handler runs. */
@Controller('seller/:sellerId')
@UseGuards(SupabaseAuthGuard, SellerManagerGuard)
export class SellerStoreController {
  constructor(
    private readonly seller: SellerService,
    private readonly products: SellerProductsService,
    private readonly commerce: SellerCommerceService,
    private readonly fulfilment: SellerOrdersService,
    private readonly coupons: SellerCouponsService,
    private readonly engage: SellerEngageService,
    private readonly members: SellerTeamService,
    private readonly uploads: SellerUploadsService,
  ) {}

  /** kind: product-photo, logo or banner. Answers with a public https link to save on the record. */
  @RequireSellerPermission('products.write')
  @Post('uploads')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 0 },
    }),
  )
  upload(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @Query('kind') kind: string,
    @UploadedFile() file: UploadedImage,
  ) {
    return this.uploads.image(sellerId, kind, file);
  }

  /** A short MP4 or WebM for the storefront. */
  @RequireSellerPermission('profile.write')
  @Post('videos')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_VIDEO_BYTES, files: 1, fields: 0 },
    }),
  )
  uploadVideo(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @UploadedFile() file: UploadedImage | undefined,
  ) {
    return this.uploads.video(sellerId, file);
  }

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

  @RequireSellerPermission('profile.read')
  @Get('storefront')
  storefront(@Param('sellerId', ParseUUIDPipe) sellerId: string) {
    return this.seller.storefront(sellerId);
  }

  /** Publishes, or keeps a draft. Every field is checked before it is saved. */
  @RequireSellerPermission('profile.write')
  @Put('storefront')
  saveStorefront(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @CurrentUser() user: AuthUser,
    @Body() body: SaveStorefrontDto,
  ) {
    return this.seller.saveStorefront(
      sellerId,
      user.id,
      body.sections,
      body.design,
      body.draft,
    );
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

  /** Brings an archived product back as a draft: it is reviewed again before it goes on sale. */
  @RequireSellerPermission('products.submit')
  @Post('products/:productId/restore')
  @HttpCode(200)
  restoreProduct(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.products.restore(sellerId, user.id, productId);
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

  @RequireSellerPermission('orders.read')
  @Get('orders/:orderId')
  order(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ) {
    return this.fulfilment.get(sellerId, orderId);
  }

  @RequireSellerPermission('orders.write')
  @Patch('orders/:orderId/status')
  advanceOrder(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: OrderStatusDto,
  ) {
    return this.fulfilment.advance(sellerId, user.id, orderId, dto);
  }

  /** Managers and the owner: it releases stock and records money owed to the shopper. */
  @RequireSellerPermission('returns.write')
  @Post('orders/:orderId/cancel')
  @HttpCode(200)
  cancelOrder(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CancelOrderDto,
  ) {
    return this.fulfilment.cancel(sellerId, user.id, orderId, dto.reason);
  }

  @RequireSellerPermission('returns.write')
  @Patch('returns/:returnId')
  decideReturn(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @Param('returnId', ParseUUIDPipe) returnId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: ReturnDecisionDto,
  ) {
    return this.fulfilment.decideReturn(sellerId, user.id, returnId, dto);
  }

  @RequireSellerPermission('coupons.read')
  @Get('coupons')
  listCoupons(@Param('sellerId', ParseUUIDPipe) sellerId: string) {
    return this.coupons.list(sellerId);
  }

  @RequireSellerPermission('coupons.write')
  @Post('coupons')
  @HttpCode(201)
  createCoupon(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateCouponDto,
  ) {
    return this.coupons.create(sellerId, user.id, dto);
  }

  @RequireSellerPermission('coupons.write')
  @Patch('coupons/:couponId')
  updateCoupon(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @Param('couponId', ParseUUIDPipe) couponId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateCouponDto,
  ) {
    return this.coupons.update(sellerId, user.id, couponId, dto);
  }

  @RequireSellerPermission('reviews.write')
  @Put('reviews/:reviewId/reply')
  replyReview(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @Param('reviewId', ParseUUIDPipe) reviewId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: ReplyDto,
  ) {
    return this.engage.reply(sellerId, user.id, reviewId, dto.reply);
  }

  @RequireSellerPermission('reviews.read')
  @Get('questions')
  questions(@Param('sellerId', ParseUUIDPipe) sellerId: string) {
    return this.engage.questions(sellerId);
  }

  @RequireSellerPermission('reviews.write')
  @Patch('questions/:questionId')
  answerQuestion(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @Param('questionId', ParseUUIDPipe) questionId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: AnswerDto,
  ) {
    return this.engage.answer(sellerId, user.id, questionId, dto);
  }

  @RequireSellerPermission('overview.read')
  @Get('insights')
  insights(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @Query() query: DaysQueryDto,
  ) {
    return this.engage.insights(sellerId, query.days);
  }

  @RequireSellerPermission('audit.read')
  @Get('audit')
  auditLog(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @Query() query: PageQueryDto,
  ) {
    return this.engage.audit(sellerId, query.page, query.limit);
  }

  @RequireSellerPermission('overview.read')
  @Get('notifications')
  notifications(@Param('sellerId', ParseUUIDPipe) sellerId: string) {
    return this.engage.notifications(sellerId);
  }

  @RequireSellerPermission('help.use')
  @Get('help')
  helpList(@Param('sellerId', ParseUUIDPipe) sellerId: string) {
    return this.engage.help(sellerId);
  }

  @RequireSellerPermission('help.use')
  @Post('help')
  @HttpCode(201)
  askHelp(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: HelpDto,
  ) {
    return this.engage.askHelp(sellerId, user.id, dto);
  }

  @RequireSellerPermission('kyc.write')
  @Put('kyc')
  submitKyc(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: KycDto,
  ) {
    return this.seller.submitKyc(sellerId, user.id, dto);
  }

  @RequireSellerPermission('team.write')
  @Get('team/invitations')
  invitations(@Param('sellerId', ParseUUIDPipe) sellerId: string) {
    return this.members.invitations(sellerId);
  }

  @RequireSellerPermission('team.write')
  @Post('team/invitations')
  @HttpCode(201)
  invite(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: InviteSellerDto,
  ) {
    return this.members.invite(sellerId, user.id, dto.email, dto.role);
  }

  @RequireSellerPermission('team.write')
  @Delete('team/invitations/:invitationId')
  revokeInvitation(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @Param('invitationId', ParseUUIDPipe) invitationId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.members.revoke(sellerId, user.id, invitationId);
  }

  @RequireSellerPermission('team.write')
  @Patch('team/members/:memberId')
  changeMember(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: MemberRoleDto,
  ) {
    return this.members.changeMember(sellerId, user.id, memberId, {
      role: dto.role,
    });
  }

  @RequireSellerPermission('team.write')
  @Delete('team/members/:memberId')
  removeMember(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.members.changeMember(sellerId, user.id, memberId, {
      remove: true,
    });
  }
}
