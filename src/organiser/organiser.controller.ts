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
import { CreateApplicationDto } from './dto/create-application.dto';
import { OrganiserService } from './organiser.service';

@Controller('organiser')
@UseGuards(SupabaseAuthGuard)
export class OrganiserController {
  constructor(private readonly organiser: OrganiserService) {}

  /** The signed-in user's organisers and what each may do. Empty until they apply. */
  @Get('me')
  async me(@CurrentUser() user: AuthUser) {
    return { organisers: await this.organiser.memberships(user.id) };
  }

  /** Become an organiser. Needs only a name and type; PAN and the rest can come later. */
  @Post('applications')
  @HttpCode(201)
  apply(@CurrentUser() user: AuthUser, @Body() dto: CreateApplicationDto) {
    return this.organiser.apply(user.id, dto);
  }
}
