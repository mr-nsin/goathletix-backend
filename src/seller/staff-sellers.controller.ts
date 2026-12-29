import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import { SupabaseAuthGuard } from '../auth/supabase-auth.guard';
import type { AuthUser } from '../auth/supabase-auth.guard';
import { PlatformStaffGuard } from '../staff/platform-staff.guard';
import {
  StaffHelpReplyDto,
  StaffProductReviewDto,
  StaffSellerDecisionDto,
  StaffSellerQueryDto,
} from './dto/seller-ops.dto';
import { StaffSellersService } from './staff-sellers.service';

@Controller('staff/marketplace')
@UseGuards(SupabaseAuthGuard, PlatformStaffGuard)
export class StaffSellersController {
  constructor(private readonly staff: StaffSellersService) {}

  @Get('sellers')
  sellers(@Query() query: StaffSellerQueryDto) {
    return this.staff.sellers(query.status);
  }

  @Patch('sellers/:sellerId')
  decideSeller(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: StaffSellerDecisionDto,
  ) {
    return this.staff.decideSeller(user.id, sellerId, dto);
  }

  @Get('products')
  productQueue() {
    return this.staff.productQueue();
  }

  @Patch('products/:productId')
  reviewProduct(
    @Param('productId', ParseUUIDPipe) productId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: StaffProductReviewDto,
  ) {
    return this.staff.reviewProduct(user.id, productId, dto);
  }

  @Get('help')
  helpQueue() {
    return this.staff.helpQueue();
  }

  @Patch('help/:requestId')
  replyHelp(
    @Param('requestId', ParseUUIDPipe) requestId: string,
    @Body() dto: StaffHelpReplyDto,
  ) {
    return this.staff.replyHelp(requestId, dto.reply);
  }
}
