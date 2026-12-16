import { Type } from 'class-transformer';
import {
  IsInt,
  IsISO8601,
  IsOptional,
  IsUUID,
  Matches,
  Max,
  Min,
} from 'class-validator';

export class AuditLogQueryDto {
  @IsOptional() @IsUUID() eventId?: string;
  @IsOptional() @IsUUID() actorId?: string;
  /** `coupon` or `coupon.cr`: matched as a prefix. */
  @IsOptional()
  @Matches(/^[a-z_]{1,40}(\.[a-z_]{0,40})?$/)
  action?: string;
  @IsOptional() @IsISO8601() from?: string;
  @IsOptional() @IsISO8601() to?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}
