import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

/** Skips validation only when the field is absent; null is still rejected. */
const Optional = () => ValidateIf((_, value) => value !== undefined);
const trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

export const CERTIFICATE_KINDS = [
  'participation',
  'finisher',
  'winner',
] as const;
const HEX_COLOUR = /^#[0-9a-fA-F]{6}$/;
// A Storage path only: images are never stored inline.
const STORAGE_PATH = /^(?!data:)[\w\-./]+$/;

export class CreateCertificateTemplateDto {
  @trim() @IsString() @Length(3, 120) name!: string;
  @IsIn(CERTIFICATE_KINDS) kind!: string;
  @trim() @IsString() @Length(3, 120) title!: string;
  @trim() @IsString() @Length(15, 2000) body!: string;
  @trim() @IsString() @Length(2, 120) signatoryName!: string;
  @Optional() @IsString() @MaxLength(120) signatoryRole?: string;
  @Optional() @Matches(HEX_COLOUR) accent?: string;
  @Optional() @IsIn(['landscape', 'portrait']) orientation?: string;
  @Optional()
  @IsString()
  @MaxLength(300)
  @Matches(STORAGE_PATH)
  logoPath?: string;
  @Optional() @IsBoolean() showTeam?: boolean;
  @Optional() @IsBoolean() showPosition?: boolean;
  @Optional() @IsBoolean() showResult?: boolean;
  @Optional() @IsString() @MaxLength(30) resultLabel?: string;
  @Optional() @IsBoolean() allEvents?: boolean;
  /** Designer settings, kept as sent (column `design`, size capped by the database). */
  @Optional() @IsObject() design?: Record<string, unknown>;
  @Optional()
  @IsArray()
  @ArrayMaxSize(200)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  eventIds?: string[];
}

export class UpdateCertificateTemplateDto {
  @Optional() @trim() @IsString() @Length(3, 120) name?: string;
  @Optional() @IsIn(CERTIFICATE_KINDS) kind?: string;
  @Optional() @trim() @IsString() @Length(3, 120) title?: string;
  @Optional() @trim() @IsString() @Length(15, 2000) body?: string;
  @Optional() @trim() @IsString() @Length(2, 120) signatoryName?: string;
  @Optional() @IsString() @MaxLength(120) signatoryRole?: string;
  @Optional() @Matches(HEX_COLOUR) accent?: string;
  @Optional() @IsIn(['landscape', 'portrait']) orientation?: string;
  @Optional()
  @IsString()
  @MaxLength(300)
  @Matches(STORAGE_PATH)
  logoPath?: string;
  @Optional() @IsBoolean() showTeam?: boolean;
  @Optional() @IsBoolean() showPosition?: boolean;
  @Optional() @IsBoolean() showResult?: boolean;
  @Optional() @IsString() @MaxLength(30) resultLabel?: string;
  @Optional() @IsBoolean() allEvents?: boolean;
  /** Designer settings, kept as sent (column `design`, size capped by the database). */
  @Optional() @IsObject() design?: Record<string, unknown>;
  @Optional() @IsBoolean() isActive?: boolean;
  @Optional()
  @IsArray()
  @ArrayMaxSize(200)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  eventIds?: string[];
}

/** Either a list of tickets or every checked-in finisher, never both. position and resultText only with one ticket. */
export class IssueCertificatesDto {
  @IsUUID() templateId!: string;
  @Optional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  ticketIds?: string[];
  @Optional() @IsBoolean() allFinishers?: boolean;
  @Optional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(32767)
  position?: number;
  @Optional() @trim() @IsString() @Length(1, 60) resultText?: string;
}
