import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export const FORM_KINDS = ['volunteer', 'sponsor', 'feedback'] as const;
export type FormKind = (typeof FORM_KINDS)[number];

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class SaveFormDto {
  @IsIn(FORM_KINDS) kind!: FormKind;
  /** Left out: the form is for the organiser as a whole. */
  @IsOptional() @IsUUID() eventId?: string;
  @IsBoolean() isEnabled!: boolean;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(600) intro?: string;
}

/** Which fields each kind requires is checked in the service. */
export class FormReplyDto {
  @IsOptional() @Transform(trim) @IsString() @MaxLength(120) name?: string;
  @IsOptional() @Transform(trim) @IsEmail() @MaxLength(254) email?: string;
  @IsOptional()
  @Transform(trim)
  @Matches(/^[0-9+()\- ]{7,20}$/, { message: 'Enter a valid phone number' })
  phone?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(160) company?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(10) rating?: number;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(2000) message?: string;
  /** The person agrees that the organiser may contact them. */
  @IsOptional() @IsBoolean() consent?: boolean;
}
