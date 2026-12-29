import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import { SupabaseAuthGuard } from '../auth/supabase-auth.guard';
import type { AuthUser } from '../auth/supabase-auth.guard';
import { ApplyDto } from './dto/seller.dto';
import { AcceptSellerInviteDto } from './dto/seller-ops.dto';
import { SellerTeamService } from './seller-team.service';
import { sellerAgreement } from './seller-agreement';
import { SellerService } from './seller.service';

/** The signed-in user's own sellers, and applying to become one. */
@Controller('seller')
@UseGuards(SupabaseAuthGuard)
export class SellerController {
  constructor(
    private readonly seller: SellerService,
    private readonly members: SellerTeamService,
  ) {}

  /** A signed-in person opens a store invitation link. */
  @Post('invitations/accept')
  @HttpCode(200)
  accept(@CurrentUser() user: AuthUser, @Body() dto: AcceptSellerInviteDto) {
    return this.members.accept(user, dto.token);
  }

  /** The configured seller agreement, or a draft with nothing to accept. */
  @Get('agreement')
  agreement() {
    return sellerAgreement();
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.seller.me(user.id);
  }

  @Post('applications')
  @HttpCode(201)
  apply(@CurrentUser() user: AuthUser, @Body() dto: ApplyDto) {
    return this.seller.apply(user.id, dto);
  }
}
