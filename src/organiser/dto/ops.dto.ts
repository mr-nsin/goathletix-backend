import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';

/** Skips validation only when the field is absent; null is still rejected. */
const Optional = () => ValidateIf((_, value) => value !== undefined);

export const PARTICIPANT_FILTERS = [
  'paid',
  'pending',
  'checked_in',
  'cancelled',
  'no_bib',
] as const;
export type ParticipantFilter = (typeof PARTICIPANT_FILTERS)[number];

export const PARTICIPANT_SORTS = [
  'newest',
  'oldest',
  'name',
  'amount_high',
  'amount_low',
] as const;
export type ParticipantSort = (typeof PARTICIPANT_SORTS)[number];

export class ParticipantsQueryDto {
  @Optional() @IsUUID() eventId?: string;
  /** One ticket type of an event. */
  @Optional() @IsUUID() categoryId?: string;
  @Optional() @IsIn(['male', 'female', 'other']) gender?: string;
  @Optional() @IsIn(PARTICIPANT_SORTS) sort?: ParticipantSort;
  @Optional() @IsIn(PARTICIPANT_FILTERS) status?: ParticipantFilter;
  @Optional() @IsString() @Length(0, 80) q?: string;
  @Optional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @Optional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

export class OverviewQueryDto {
  @Optional() @IsUUID() eventId?: string;
  @Optional() @Type(() => Number) @IsInt() @Min(7) @Max(180) days?: number;
}

export class StatsQueryDto {
  @Optional() @IsUUID() eventId?: string;
}

export class UpdateParticipantDto {
  /** Null clears the bib. */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @Matches(/^[A-Za-z0-9-]{1,12}$/)
  bib?: string | null;

  @Optional() @IsBoolean() checkedIn?: boolean;
}

export class AssignBibsDto {
  @IsUUID() eventId!: string;
  /** Omit it to use the event's saved number scheme (prefix, padding, division blocks). */
  @Optional() @IsInt() @Min(1) @Max(1_000_000) start?: number;
}

export class CreateCouponDto {
  @Matches(/^[A-Za-z0-9_-]{3,32}$/) code!: string;
  @IsIn(['percent', 'flat']) discount_type!: 'percent' | 'flat';
  @IsInt() @Min(1) @Max(10_000_000) discount_value!: number;
  @Optional() @IsInt() @Min(1) usage_limit?: number;
  @Optional() @IsUUID() event_id?: string;
  @Optional() @IsISO8601() ends_at?: string;
}

export class UpdateCouponDto {
  @IsBoolean() is_active!: boolean;
}
