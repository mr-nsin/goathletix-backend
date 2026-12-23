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
import { SellerService } from './seller.service';

/** The signed-in user's own sellers, and applying to become one. */
@Controller('seller')
@UseGuards(SupabaseAuthGuard)
export class SellerController {
  constructor(private readonly seller: SellerService) {}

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
