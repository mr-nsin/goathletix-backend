import { LOCKABLE_FIELDS } from '../../../registrations/changes-window';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

const HEX = /^#[0-9a-fA-F]{6}$/;
const STATION_KEY = /^[a-z][a-z_]{1,23}$/;
const FIELD_KEY = /^[a-z][a-z0-9_]{1,40}$/;

export const FEE_KINDS = ['custom_fee', 'addon'] as const;
export const GENDERS = ['open', 'female', 'male', 'mixed'] as const;
export const SURVEY_PHASES = ['pre', 'post'] as const;
export const TICKET_FIELDS = [
  'name',
  'ticket',
  'category',
  'team',
  'number',
  'date',
  'city',
  'order',
] as const;
export const FIELD_TYPES = [
  'text',
  'textarea',
  'number',
  'date',
  'select',
  'multiselect',
  'checkbox',
  'tshirt_size',
  'phone',
  'email',
  'emergency_contact',
  'blood_group',
  'club',
  'file',
] as const;

export class CancellationRuleDto {
  @Type(() => Number) @IsInt() @Min(0) @Max(3650) daysBefore!: number;
  @Type(() => Number) @IsInt() @Min(0) @Max(100) refundPct!: number;
}

export class SettingsDto {
  @IsOptional() @IsBoolean() registrationOpen?: boolean;
  @IsOptional() @IsBoolean() showRemaining?: boolean;
  @IsOptional() @IsBoolean() buyerDetailsOnly?: boolean;
  @IsOptional() @IsBoolean() applicationBased?: boolean;
  @IsOptional() @IsBoolean() restricted?: boolean;
  @IsOptional() @IsBoolean() participantsCanEdit?: boolean;
  @IsOptional() @IsBoolean() allowTransfer?: boolean;
  @IsOptional() @IsBoolean() allowCancellation?: boolean;
  @IsOptional() @IsBoolean() refundOnCancel?: boolean;
  @IsOptional() @IsBoolean() allowOfflineRegistration?: boolean;
  @IsOptional() @IsBoolean() allowBulkUpload?: boolean;
  @IsOptional() @IsBoolean() allowCoupons?: boolean;
  @IsOptional() @IsBoolean() requireIdProof?: boolean;
  @IsOptional() @IsBoolean() notifyEmail?: boolean;
  @IsOptional() @IsBoolean() notifySms?: boolean;
  @IsOptional() @IsBoolean() notifyWhatsapp?: boolean;

  /** Look of the booking confirmation screen. Needs supabase/pending/20261223000001_confirmation_and_feedback.sql. */
  @IsOptional()
  @Matches(/^[a-z0-9-]{1,40}$/)
  confirmationTemplate?: string;

  /** Event-day stations this event runs (check-in, kit, medal, refreshments, ...). Needs supabase/pending/*_event_form_fields.sql. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @ArrayUnique()
  @Matches(STATION_KEY, { each: true })
  eventDayStations?: string[];

  /** Details participants may not change themselves. Needs supabase/pending/*_organiser_field_locks.sql. */
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(LOCKABLE_FIELDS, { each: true })
  lockedFields?: string[];

  /** Exact end of online sales, replacing the registration close date; null goes back to the date. */
  @ValidateIf((_, v) => v !== undefined && v !== null)
  @IsDateString()
  salesEndAt?: string | null;

  /** null clears the lock. */
  @ValidateIf((_, v) => v !== undefined && v !== null)
  @IsDateString()
  editLockedAt?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => CancellationRuleDto)
  cancellationRules?: CancellationRuleDto[];
}

export class FeeItemDto {
  @IsIn(FEE_KINDS) kind!: (typeof FEE_KINDS)[number];
  @IsString() @Length(2, 80) name!: string;
  @Type(() => Number) @IsInt() @Min(0) @Max(100_000_000) amountInr!: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
  /** For an add-on sold as a bundle: what it contains. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @Length(1, 60, { each: true })
  bundleItems?: string[];
}

export class FeesDto {
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => FeeItemDto)
  items!: FeeItemDto[];
}

export class TabDto {
  @IsString() @Length(1, 60) title!: string;
  @IsString() @MaxLength(20000) body!: string;
}

export class TabsDto {
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => TabDto)
  tabs!: TabDto[];
}

export class SurveyDto {
  @IsBoolean() isEnabled!: boolean;
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @Length(1, 300, { each: true })
  questions!: string[];
}

export class DivisionDto {
  @IsString() @Length(1, 60) name!: string;
  @IsOptional() @IsIn(GENDERS) gender?: (typeof GENDERS)[number];
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(120) minAge?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(120) maxAge?: number;
  @IsOptional() @IsBoolean() isMinor?: boolean;
}

export class DivisionsDto {
  @IsArray()
  @ArrayMaxSize(60)
  @ValidateNested({ each: true })
  @Type(() => DivisionDto)
  divisions!: DivisionDto[];
}

export class TicketDesignDto {
  @IsOptional() @Matches(HEX) accent?: string;
  @IsOptional() @IsIn(['light', 'dark', 'brand']) theme?: string;
  @ValidateIf((_, v) => v !== undefined && v !== null)
  @IsString()
  @MaxLength(300)
  logoPath?: string | null;
  @IsOptional()
  @IsArray()
  @IsIn(TICKET_FIELDS, { each: true })
  fields?: string[];
  @IsOptional() @IsBoolean() showQr?: boolean;
  @ValidateIf((_, v) => v !== undefined && v !== null)
  @IsString()
  @MaxLength(120)
  tagline?: string | null;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
  @IsOptional() @IsObject() design?: Record<string, unknown>;
}

export class NumberRangeDto {
  @IsUUID() divisionId!: string;
  @Type(() => Number) @IsInt() @Min(0) start!: number;
  @Type(() => Number) @IsInt() @Min(0) end!: number;
}

export class NumberSchemeDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsString() @MaxLength(4) prefix?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) startNumber?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(6) padDigits?: number;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(60)
  @ValidateNested({ each: true })
  @Type(() => NumberRangeDto)
  ranges?: NumberRangeDto[];
  @IsOptional() @Matches(HEX) accent?: string;
  @IsOptional() @IsBoolean() showName?: boolean;
  @IsOptional() @IsBoolean() showCategory?: boolean;
  @IsOptional() @IsBoolean() showTeam?: boolean;
  @IsOptional() @IsBoolean() showEvent?: boolean;
  @IsOptional() @IsIn(['card', 'large']) cardSize?: string;
  @IsOptional() @IsObject() design?: Record<string, unknown>;
}

/** Show a question only when an earlier question has (or lacks) a given answer. Stored in `event_form_fields.show_if`. */
export class ShowIfDto {
  @Matches(FIELD_KEY) fieldKey!: string;
  @IsIn(['is', 'isnot']) op!: 'is' | 'isnot';
  @IsString() @MaxLength(100) value!: string;
}

export class FormFieldDto {
  @Matches(FIELD_KEY) fieldKey!: string;
  @IsString() @Length(1, 200) label!: string;
  @IsIn(FIELD_TYPES) fieldType!: (typeof FIELD_TYPES)[number];
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @Length(1, 100, { each: true })
  options?: string[];
  @IsOptional() @IsBoolean() isRequired?: boolean;
  @IsOptional() @IsString() @MaxLength(300) helpText?: string;
  @IsOptional() @IsIn(['dob', 'roster']) semantic?: 'dob' | 'roster';
  @IsOptional() @Type(() => Number) @IsInt() @Min(2) @Max(30) maxItems?: number;
  @IsOptional() @IsBoolean() isSensitive?: boolean;
  @ValidateIf((_, v) => v !== undefined && v !== null)
  @IsUUID()
  categoryId?: string | null;
  @ValidateIf((_, v) => v !== undefined && v !== null)
  @ValidateNested()
  @Type(() => ShowIfDto)
  showIf?: ShowIfDto | null;
}

export class FormDto {
  @IsArray()
  @ArrayMaxSize(60)
  @ValidateNested({ each: true })
  @Type(() => FormFieldDto)
  fields!: FormFieldDto[];
}

/**
 * Landing page (GA-074). The shape is checked loosely here (whitelist keeps only these keys) and strictly by
 * validateLanding() in landing.ts, which the service always runs: the client is never trusted.
 */
export class LandingDto {
  @IsOptional() @IsString() @MaxLength(20) status?: string;
  @IsOptional() @IsString() @MaxLength(20) template?: string;
  @IsOptional() @IsObject() theme?: Record<string, unknown>;
  @IsOptional() @IsObject() hero?: Record<string, unknown>;
  @IsOptional() @IsArray() @ArrayMaxSize(40) sections?: unknown[];
  @IsOptional() @IsObject() cta?: Record<string, unknown>;
  @IsOptional() @IsObject() footer?: Record<string, unknown>;
  @IsOptional() @IsObject() experiment?: Record<string, unknown>;
  @IsOptional() @IsObject() labels?: Record<string, unknown>;
  @IsOptional() @IsArray() @ArrayMaxSize(40) menuHidden?: unknown[];
  @IsOptional() @IsArray() @ArrayMaxSize(8) blocks?: unknown[];
  @IsOptional() @IsArray() @ArrayMaxSize(3) pages?: unknown[];
}
