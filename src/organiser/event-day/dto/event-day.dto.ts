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

  /** Idempotency key made by the desk when the mark is first taken. A retry with the same key never counts twice. */
  @IsOptional()
  @IsUUID()
  clientMarkId?: string;
}

/** Keyset paging of the people on the event-day desk. `cursor` is the last id of the previous page. */
export class PeopleQueryDto {
  @IsOptional()
  @IsUUID()
  cursor?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  limit?: number;

  /** Server search by name, bib or phone. */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  q?: string;
}
