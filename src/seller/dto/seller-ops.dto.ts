import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsISO8601,
  IsString,
  IsUrl,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { AGE_GROUPS, PRODUCT_CATEGORIES, SPORT_TYPES } from '../seller.logic';

const Optional = () => ValidateIf((_, v) => v !== undefined);
const Clearable = () => ValidateIf((_, v) => v !== undefined && v !== null);
const trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );
const upper = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  );
const lower = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  );

export const FULFILMENT_STEPS = [
  'accepted',
  'packed',
  'shipped',
  'delivered',
] as const;

export class OrderStatusDto {
  @IsIn(FULFILMENT_STEPS) status!: (typeof FULFILMENT_STEPS)[number];
  @Optional() @trim() @IsString() @Length(2, 60) carrier?: string;
  @Optional()
  @trim()
  @Matches(/^[A-Za-z0-9-]{4,40}$/, {
    message: 'Tracking number: 4 to 40 letters, numbers or dashes',
  })
  tracking_number?: string;
  @Optional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(500)
  tracking_url?: string;
}

export class ReturnDecisionDto {
  @IsIn(['approved', 'rejected', 'received']) status!: string;
  @Optional() @trim() @IsString() @MaxLength(500) seller_note?: string;
}

class CouponFields {
  @Clearable()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_000_000)
  max_discount_inr?: number | null;
  @Clearable()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  usage_limit?: number | null;
  @Clearable() @IsISO8601() starts_at?: string | null;
  @Clearable() @IsISO8601() ends_at?: string | null;
  @Optional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10_000_000)
  min_order_inr?: number;
  @Optional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  per_user_limit?: number;
  @Optional() @IsBoolean() is_active?: boolean;
}

export class CreateCouponDto extends CouponFields {
  @upper()
  @Matches(/^[A-Z0-9]{4,20}$/, {
    message: 'Code: 4 to 20 letters or numbers',
  })
  code!: string;
  @IsIn(['percent', 'flat']) discount_type!: 'percent' | 'flat';
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_000_000)
  discount_value!: number;
}

/** The code and discount of a coupon never change once shared: switch it off and make another. */
export class UpdateCouponDto extends CouponFields {}

export class CancelOrderDto {
  /** Kept on the order and in the activity log. */
  @trim() @IsString() @Length(3, 300) reason!: string;
}

export class ReplyDto {
  /** Null removes the reply. */
  @ValidateIf((_, v) => v !== null)
  @trim()
  @IsString()
  @Length(2, 2000)
  reply!: string | null;
}

export class AnswerDto {
  @Optional() @trim() @IsString() @Length(2, 2000) answer?: string;
  @Optional() @IsIn(['open', 'answered', 'hidden']) status?: string;
}

export class AskDto {
  @trim() @IsString() @Length(5, 1000) question!: string;
}

export class HelpDto {
  @trim() @IsString() @Length(3, 120) subject!: string;
  @trim() @IsString() @Length(10, 2000) message!: string;
}

export class InviteSellerDto {
  @lower() @IsEmail() @MaxLength(120) email!: string;
  @IsIn(['manager', 'staff']) role!: 'manager' | 'staff';
}
export class MemberRoleDto {
  @IsIn(['manager', 'staff']) role!: 'manager' | 'staff';
}
export class AcceptSellerInviteDto {
  @IsString() @Length(20, 200) token!: string;
}

export const BUSINESS_TYPES = [
  'individual',
  'proprietorship',
  'partnership',
  'llp',
  'private_limited',
  'public_limited',
  'other',
] as const;

/** Business details for staff review. PAN and bank details are deliberately not collected here. */
export class KycDto {
  @trim() @IsString() @Length(2, 160) legal_name!: string;
  @IsIn(BUSINESS_TYPES) business_type!: string;
  @Optional()
  @upper()
  @Matches(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, {
    message: 'That GSTIN is not in the right format',
  })
  gstin?: string;
  @trim() @IsString() @Length(5, 200) address_line!: string;
  @trim() @IsString() @Length(2, 80) city!: string;
  @trim() @IsString() @Length(2, 80) state!: string;
  @Matches(/^[1-9][0-9]{5}$/, { message: 'PIN code is 6 digits' })
  pincode!: string;

  /* PAN and bank are needed once; left out, what is on file stays. Never logged or returned. */
  @Optional()
  @upper()
  @Matches(/^[A-Z]{5}[0-9]{4}[A-Z]$/, {
    message: 'That PAN is not in the right format',
  })
  pan?: string;
  @Optional() @trim() @IsString() @Length(2, 120) account_holder?: string;
  @Optional() @trim() @IsString() @Length(2, 120) bank_name?: string;
  @Optional()
  @upper()
  @Matches(/^[A-Z]{4}0[A-Z0-9]{6}$/, {
    message: 'That IFSC is not in the right format',
  })
  ifsc?: string;
  /** Only the last four digits are kept. */
  @Optional()
  @trim()
  @Matches(/^[0-9]{9,18}$/, { message: 'Account number is 9 to 18 digits' })
  account_number?: string;
  @Optional() @trim() @IsString() @MaxLength(60) upi_id?: string;
  /** The seller agreement version ticked on the form, when one is configured. */
  @Optional() @IsString() @Length(1, 40) agreement_version?: string;
}

export class DaysQueryDto {
  @Optional() @Type(() => Number) @IsInt() @Min(7) @Max(90) days?: number;
}

/* ----- public store ----- */
export class TrackDto {
  @IsIn(['impressions', 'clicks']) metric!: 'impressions' | 'clicks';
}

export class ShopQueryDto {
  @Optional() @trim() @IsString() @MaxLength(80) q?: string;
  @Optional() @IsIn(PRODUCT_CATEGORIES) category?: string;
  @Optional() @IsIn(SPORT_TYPES) sport?: string;
  @Optional() @IsIn(AGE_GROUPS) age?: string;
  @Optional() @Type(() => Number) @IsInt() @Min(1) @Max(1000) page?: number;
  @Optional() @Type(() => Number) @IsInt() @Min(1) @Max(48) limit?: number;
}

/* ----- platform staff ----- */
export class StaffSellerQueryDto {
  @Optional() @IsIn(['pending', 'active', 'suspended']) status?: string;
}
export class StaffSellerDecisionDto {
  @Optional() @IsIn(['pending', 'active', 'suspended']) status?: string;
  @Optional() @IsIn(['verified', 'rejected']) kyc_status?: string;
  @Optional() @trim() @IsString() @MaxLength(500) note?: string;
}
export class StaffProductReviewDto {
  @IsIn(['approved', 'rejected', 'changes_requested']) decision!: string;
  @Optional() @trim() @IsString() @MaxLength(500) note?: string;
}
export class StaffHelpReplyDto {
  @trim() @IsString() @Length(2, 2000) reply!: string;
}
