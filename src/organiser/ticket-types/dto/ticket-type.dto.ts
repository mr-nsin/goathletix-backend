import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsISO8601,
  IsString,
  Length,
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

export class CreateTicketTypeDto {
  @trim() @IsString() @Length(1, 80) name!: string;
  @Type(() => Number) @IsInt() @Min(0) priceInr!: number;
  @Optional() @Type(() => Number) @IsInt() @Min(1) capacity?: number;
  @Optional() @IsString() @MaxLength(2000) description?: string;
  @Optional() @IsISO8601() salesStartAt?: string;
  @Optional() @IsISO8601() salesEndAt?: string;
}

export class UpdateTicketTypeDto {
  @Optional() @trim() @IsString() @Length(1, 80) name?: string;
  @Optional() @Type(() => Number) @IsInt() @Min(0) priceInr?: number;
  @Optional() @Type(() => Number) @IsInt() @Min(1) capacity?: number;
  @Optional() @IsString() @MaxLength(2000) description?: string;
  @Optional() @IsISO8601() salesStartAt?: string;
  @Optional() @IsISO8601() salesEndAt?: string;
  @Optional() @IsBoolean() isActive?: boolean;
  /** Needed to change the price of a type that already has paid tickets. */
  @Optional() @IsBoolean() allowPriceChange?: boolean;
  @Optional() @trim() @IsString() @Length(5, 200) reason?: string;
}
