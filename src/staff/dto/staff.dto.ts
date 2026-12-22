import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsUUID,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export const QUEUE_STATUSES = ['submitted', 'verified', 'rejected'] as const;
export const PAN_REASONS = [
  'kyc_review',
  'gst_invoice',
  'payout',
  'support',
] as const;

export class KycQueueQueryDto {
  @IsOptional()
  @IsIn(QUEUE_STATUSES)
  status?: (typeof QUEUE_STATUSES)[number];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class ApproveKycDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export class RejectKycDto {
  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  note!: string;
}

export class RevealPanDto {
  @IsIn(PAN_REASONS)
  reason!: (typeof PAN_REASONS)[number];

  /** An approved pan-reveal request. Required once dual control is set up (migration 20261219000001). */
  @IsOptional()
  @IsUUID()
  requestId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

/** A request to see one organiser's PAN. A different staff member must approve it. */
export class PanRevealRequestDto {
  @IsIn(PAN_REASONS)
  reason!: (typeof PAN_REASONS)[number];

  /** Why the PAN is needed, in plain words. Stored with the request. */
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  note!: string;
}

/** "Needs more info": staff list the fields the organiser must fix, and leave a short note. */
export class RequestMoreInfoDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(80, { each: true })
  fields!: string[];

  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  note!: string;
}
