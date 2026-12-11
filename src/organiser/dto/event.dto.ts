import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsEmail,
  IsEnum,
  IsInt,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { SportCategory } from '@prisma/client';

const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
/** Skips validation only when the field is absent; null is still rejected. */
const Optional = () => ValidateIf((_, value) => value !== undefined);

export class CategoryDto {
  @IsString() @Length(1, 60) label!: string;
  @IsInt() @Min(0) @Max(10_000_000) price_inr!: number;
  @Optional() @IsInt() @Min(1) capacity?: number;
}

/** Every field an organiser may change on a draft. Anything else is stripped by the global pipe. */
export class UpdateEventDto {
  @Optional() @IsString() @Length(2, 160) event_name?: string;
  @Optional() @IsEnum(SportCategory) sport_type?: SportCategory;
  @Optional() @Matches(DATE) start_date?: string;
  @Optional() @Matches(DATE) end_date?: string;
  @Optional() @IsString() @Length(2, 80) city?: string;
  @Optional() @IsString() @Length(2, 80) state?: string;
  @Optional() @IsString() @Length(2, 200) venue?: string;
  @Optional() @IsString() @Length(0, 5000) description?: string;
  @Optional() @IsString() @Length(0, 5000) refund_policy?: string;
  @Optional() @IsString() @Length(0, 20000) waiver_text?: string;
  @Optional() @IsEmail() contact_email?: string;
}

export class CreateEventDto {
  @IsString() @Length(2, 160) event_name!: string;
  @IsEnum(SportCategory) sport_type!: SportCategory;
  @Matches(DATE) start_date!: string;
  @Optional() @Matches(DATE) end_date?: string;
  @IsString() @Length(2, 80) city!: string;
  @IsString() @Length(2, 80) state!: string;
  @IsString() @Length(2, 200) venue!: string;
  @Optional() @IsString() @Length(0, 5000) description?: string;
  @Optional() @IsString() @Length(0, 5000) refund_policy?: string;
  @Optional() @IsString() @Length(0, 20000) waiver_text?: string;
  @Optional() @IsEmail() contact_email?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @ArrayUnique((c: CategoryDto) => c.label)
  @ValidateNested({ each: true })
  @Type(() => CategoryDto)
  categories!: CategoryDto[];
}
