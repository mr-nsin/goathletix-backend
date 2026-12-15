import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../auth/current-user.decorator';
import {
  SupabaseAuthGuard,
  type AuthUser,
} from '../../auth/supabase-auth.guard';
import { OrganiserManagerGuard } from '../organiser.guard';
import {
  SetAddressDto,
  SetBankDto,
  SetCompanyDto,
  SetGstDto,
  SetPanDto,
  UpdateProfileDto,
} from './dto/verification.dto';
import { VerificationService } from './verification.service';

/** "Path to verified": organiser profile, PAN, address, bank, company and GST details. */
@Controller('organiser/:organizerId/verification')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class VerificationController {
  constructor(private readonly verification: VerificationService) {}

  @Get()
  get(@Param('organizerId', ParseUUIDPipe) organizerId: string) {
    return this.verification.get(organizerId);
  }

  @Patch('profile')
  profile(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.verification.updateProfile(organizerId, user.id, dto);
  }

  @Put('pan')
  pan(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: SetPanDto,
  ) {
    return this.verification.setPan(organizerId, user.id, dto);
  }

  @Put('address')
  address(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: SetAddressDto,
  ) {
    return this.verification.setAddress(organizerId, user.id, dto);
  }

  @Put('bank')
  bank(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: SetBankDto,
  ) {
    return this.verification.setBank(organizerId, user.id, dto);
  }

  @Put('company')
  company(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: SetCompanyDto,
  ) {
    return this.verification.setCompany(organizerId, user.id, dto);
  }

  @Put('gst')
  gst(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: SetGstDto,
  ) {
    return this.verification.setGst(organizerId, user.id, dto);
  }

  @Post('submit')
  @HttpCode(200)
  submit(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.verification.submit(organizerId, user.id);
  }
}
