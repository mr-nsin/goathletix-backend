import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
  Matches,
} from 'class-validator';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class CancelTicketDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  reason?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10000000)
  refundInr?: number;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  refundNote?: string;

  @IsOptional()
  @IsBoolean()
  markRefunded?: boolean;
}

export const CHANGE_STATUSES = [
  'pending',
  'approved',
  'rejected',
  'withdrawn',
] as const;

export class ChangeRequestsQueryDto {
  @IsOptional()
  @IsIn(CHANGE_STATUSES)
  status?: (typeof CHANGE_STATUSES)[number];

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

export class DecideChangeDto {
  @IsBoolean()
  approve!: boolean;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class RequestCancellationDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export const CHANGE_KINDS = [
  'name',
  'ticket_type',
  'division',
  'team',
  'details',
] as const;

export class RequestChangeDto {
  @IsIn(CHANGE_KINDS)
  kind!: (typeof CHANGE_KINDS)[number];

  @Transform(trim)
  @IsString()
  @Length(1, 200)
  toValue!: string;

  @IsOptional()
  @IsUUID()
  toCategoryId?: string;

  @IsOptional()
  @IsUUID()
  toDivisionId?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class MoveTicketTypeDto {
  @IsUUID()
  toCategoryId!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class CancellationsQueryDto {
  @IsOptional()
  @IsIn(['requested', 'approved', 'rejected', 'completed', 'restored'])
  status?: 'requested' | 'approved' | 'rejected' | 'completed' | 'restored';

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

export class DecideCancellationDto {
  @IsBoolean()
  approve!: boolean;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10000000)
  refundInr?: number;

  @IsOptional()
  @IsBoolean()
  markRefunded?: boolean;
}

export class TransferTicketDto {
  @Transform(trim)
  @IsString()
  @Length(1, 200)
  newHolderName!: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsString()
  @Matches(/^[^"\\]*$/)
  @Length(3, 254)
  newHolderEmail!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(32)
  newHolderPhone?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export const GUEST_REQUEST_KINDS = ['name_correction', 'cancel'] as const;

export class GuestRequestDto {
  @IsIn(GUEST_REQUEST_KINDS)
  kind!: (typeof GUEST_REQUEST_KINDS)[number];

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  payload?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class RedemptionsQueryDto {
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

export class ValidateCouponDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsString()
  @Length(1, 40)
  code!: string;
}
