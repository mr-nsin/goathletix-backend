import {
  IsEmail,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Matches,
} from 'class-validator';

const PHONE = /^[+\d][\d\s-]{8,16}$/;
const PAN = /^[A-Za-z]{5}[0-9]{4}[A-Za-z]$/;
const GSTIN = /^[0-9]{2}[A-Za-z]{5}[0-9]{4}[A-Za-z][1-9A-Za-z]Z[0-9A-Za-z]$/;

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

/**
 * Everything beyond name and organiser type is optional: a free-event organiser never needs PAN.
 * PAN and GSTIN are checked here and again by the database CHECK constraints.
 */
export class CreateApplicationDto {
  @IsString() @Length(2, 120) name!: string;
  @IsIn(BUSINESS_TYPES) business_type!: (typeof BUSINESS_TYPES)[number];
  @IsOptional() @IsEmail() @Length(5, 160) contact_email?: string;
  @IsOptional()
  @Matches(PHONE, { message: 'contact_phone must be a mobile number' })
  contact_phone?: string;
  @IsOptional() @IsString() @Length(2, 80) city?: string;
  @IsOptional() @IsString() @Length(2, 80) state?: string;
  @IsOptional() @IsString() @Length(2, 160) legal_name?: string;
  @IsOptional()
  @Matches(PAN, { message: 'pan must look like ABCDE1234F' })
  pan?: string;
  @IsOptional()
  @Matches(GSTIN, { message: 'gstin is not valid' })
  gstin?: string;
  @IsOptional() @IsObject() address?: Record<string, unknown>;
}
