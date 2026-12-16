import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export const ITEM_PATTERN = /^[a-z][a-z_]{1,23}$/;

export class MarksQueryDto {
  @IsOptional()
  @IsISO8601()
  since?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;
}

export class MarkDto {
  @IsUUID()
  ticketId!: string;

  @IsString()
  @Matches(ITEM_PATTERN)
  item!: string;

  @IsIn(['done', 'undo', 'refused'])
  action!: 'done' | 'undo' | 'refused';

  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  deviceId?: string;
}
