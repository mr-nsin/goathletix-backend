import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const upper = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;
const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export const PAN_PATTERN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const IFSC_PATTERN = /^[A-Z]{4}0[A-Z0-9]{6}$/;

export const DECLARED_ORG_TYPES = ['individual', 'company', 'trust'] as const;
export const BUSINESS_TYPES = [
  'individual',
  'proprietorship',
  'partnership',
  'llp',
  'private_limited',
  'public_limited',
  'trust_society',
  'other',
] as const;

export class UpdateProfileDto {
  @IsOptional()
  @IsIn(DECLARED_ORG_TYPES)
  declaredOrgType?: (typeof DECLARED_ORG_TYPES)[number];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  eventTypes?: string[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(5000)
  eventsOrganised?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  eventsPerYear?: number;
}

export class SetPanDto {
  /** The full PAN. Never logged, stored in Vault through set_organizer_pan, never returned. */
  @Transform(upper)
  @Matches(PAN_PATTERN, { message: 'pan must be a valid PAN' })
  pan!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(2, 120)
  legalName?: string;
}

export class SetAddressDto {
  @Transform(trim)
  @IsString()
  @Length(3, 120)
  line1!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  line2?: string;

  @Transform(trim)
  @IsString()
  @Length(2, 80)
  city!: string;

  @Transform(trim)
  @IsString()
  @Length(2, 80)
  state!: string;

  @Transform(trim)
  @Matches(/^[1-9][0-9]{5}$/, { message: 'pincode must be 6 digits' })
  pincode!: string;
}

export class SetBankDto {
  @Transform(trim)
  @IsString()
  @Length(2, 120)
  accountHolder!: string;

  @Transform(trim)
  @IsString()
  @Length(2, 120)
  bankName!: string;

  @Transform(upper)
  @Matches(IFSC_PATTERN, { message: 'ifsc must be a valid IFSC' })
  ifsc!: string;

  /** Full account number: only the last four digits are kept; the rest is discarded in memory. */
  @Transform(trim)
  @Matches(/^[0-9]{9,18}$/, {
    message: 'accountNumber must be 9 to 18 digits',
  })
  accountNumber!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(60)
  upiId?: string;
}

export class SetCompanyDto {
  @IsIn(BUSINESS_TYPES)
  businessType!: (typeof BUSINESS_TYPES)[number];

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(5, 30)
  registrationNumber?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(2, 120)
  signatoryName?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(2, 120)
  signatoryDesignation?: string;
}

export class SetGstDto {
  @Transform(upper)
  @Matches(GSTIN_PATTERN, { message: 'gstin must be a valid GSTIN' })
  gstin!: string;

  @Transform(trim)
  @IsString()
  @Length(2, 200)
  gstLegalName!: string;
}
