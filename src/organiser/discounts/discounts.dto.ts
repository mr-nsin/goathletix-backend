import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

const trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

export class CreateDiscountRuleDto {
  @IsIn(['group', 'member']) kind!: 'group' | 'member';
  @trim() @IsString() @Length(2, 60) name!: string;
  @IsOptional() @IsInt() @Min(1) @Max(20) min_seats?: number;
  @IsIn(['percent', 'flat']) discount_type!: 'percent' | 'flat';
  @IsInt() @Min(1) @Max(1_000_000) discount_value!: number;
  @IsOptional() @trim() @IsString() @Length(3, 40) member_code?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(2000)
  @IsEmail({}, { each: true })
  member_emails?: string[];
  @IsOptional() @IsBoolean() stacks_with_coupon?: boolean;
}

export class UpdateDiscountRuleDto {
  @IsBoolean() is_active!: boolean;
}

export class QuoteSeatDto {
  @IsUUID() category_id!: string;
  @IsOptional() @IsString() @MaxLength(160) email?: string;
}

/** Public: what would the automatic discount be for these tickets? Nothing is stored. */
export class DiscountQuoteDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => QuoteSeatDto)
  seats!: QuoteSeatDto[];
  @IsOptional() @IsString() @MaxLength(40) member_code?: string;
}
