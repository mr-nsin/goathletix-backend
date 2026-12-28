import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

export class SubmitActivityDto {
  /** Metres. */
  @IsInt() @Min(100) @Max(1_000_000) distanceM!: number;
  @IsInt() @Min(1000) @Max(604_800_000) durationMs!: number;
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date must be YYYY-MM-DD' })
  activityDate!: string;
  @trim()
  @Matches(/^https:\/\/[^\s<>"']+$/i, {
    message: 'proofUrl must be a link starting with https://',
  })
  @MaxLength(500)
  proofUrl!: string;
}

export class VirtualSettingsDto {
  @IsBoolean() isVirtual!: boolean;
}

export class ActivityDecisionDto {
  @IsIn(['approve', 'reject']) decision!: 'approve' | 'reject';
  @IsOptional() @trim() @IsString() @MaxLength(300) note?: string;
}
