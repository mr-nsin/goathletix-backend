import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { SportCategory } from '@prisma/client';
import {
  CLOCK,
  DATE,
  EventPageFieldsDto,
  IsSportDetails,
  Optional,
  Url,
} from '../event-page/event-page.dto';

const textList = (maxItems: number, maxLen: number) => [
  IsArray(),
  ArrayMaxSize(maxItems),
  IsString({ each: true }),
  MaxLength(maxLen, { each: true }),
];
const decorate =
  (decorators: PropertyDecorator[]): PropertyDecorator =>
  (target, key) =>
    decorators.forEach((d) => d(target, key));

/** One ticket type (event_categories row). Everything beyond label and price is optional. */
export class CategoryDto {
  /** Update only: the existing category to change. Without it the card is added. */
  @Optional() @IsUUID() id?: string;
  @IsString() @Length(1, 60) label!: string;
  @IsInt() @Min(0) @Max(10_000_000) price_inr!: number;
  @Optional() @IsInt() @Min(1) capacity?: number;
  @Optional() @IsString() @MaxLength(2000) description?: string;
  @Optional() @decorate(textList(20, 80)) includes?: string[];
  @Optional() @decorate(textList(20, 80)) excludes?: string[];
  @Optional() @IsInt() @Min(1) @Max(50) max_per_order?: number;
  @Optional() @IsBoolean() is_hidden?: boolean;
  @Optional() @IsBoolean() is_sold_out?: boolean;
  @Optional() @IsInt() @Min(0) @Max(120) min_age?: number;
  @Optional() @IsInt() @Min(0) @Max(120) max_age?: number;
  @Optional() @Matches(DATE) age_as_on_date?: string;
  @Optional() @decorate(textList(12, 40)) required_documents?: string[];
  @Optional() @IsString() @MaxLength(300) qualifying_standard?: string;
  @Optional() @IsInt() @Min(1) @Max(50) team_size_min?: number;
  @Optional() @IsInt() @Min(1) @Max(50) team_size_max?: number;
  @Optional() @IsString() @MaxLength(1000) eligibility_notes?: string;
  /** '' means open to all. */
  @Optional() @IsIn(['', 'open', 'male', 'female', 'mixed']) gender?: string;
  @Optional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  @Max(5000)
  distance_km?: number;
  @Optional() @Matches(CLOCK) start_time?: string;
  @Optional() @IsInt() @Min(0) @Max(10080) cutoff_minutes?: number;
  @Optional() @Matches(DATE) session_starts_on?: string;
  @Optional() @Matches(DATE) session_ends_on?: string;
  @Optional() @IsInt() @Min(0) @Max(10_000_000) compare_at_price_inr?: number;
  @Optional() @IsInt() @Min(0) @Max(10_000_000) deposit_inr?: number;
  @Optional() @IsInt() @Min(0) @Max(365) balance_due_days?: number;
  @Optional()
  @IsIn(['participant', 'team', 'spectator', 'add_on', 'addon'])
  ticket_kind?: string;
  @Optional() @IsString() @MaxLength(300) team_composition?: string;
  @Url() course_map_url?: string;
  @Optional() @IsBoolean() is_timed?: boolean;
  @Optional() @IsSportDetails() sport_details?: Record<string, unknown>;
}

/** Every field an organiser may change on a draft. Anything else is stripped by the global pipe. */
export class UpdateEventDto extends EventPageFieldsDto {
  @Optional() @IsString() @Length(2, 160) event_name?: string;
  @Optional() @IsEnum(SportCategory) sport_type?: SportCategory;
  @Optional() @Matches(DATE) start_date?: string;
  @Optional() @Matches(DATE) end_date?: string;
  @Optional() @IsString() @Length(2, 80) city?: string;
  @Optional() @IsString() @Length(2, 80) state?: string;
  @Optional() @IsString() @Length(2, 200) venue?: string;
  @Optional() @IsString() @Length(0, 20000) description?: string;
  @Optional() @IsString() @Length(0, 5000) refund_policy?: string;
  @Optional() @IsString() @Length(0, 20000) waiver_text?: string;
  @Optional() @IsEmail() contact_email?: string;

  /** Edit existing ticket types (with `id`) or add new ones. Ticket types are never deleted here. */
  @Optional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @ArrayUnique((c: CategoryDto) => c.label)
  @ValidateNested({ each: true })
  @Type(() => CategoryDto)
  categories?: CategoryDto[];
}

export class CreateEventDto extends EventPageFieldsDto {
  @IsString() @Length(2, 160) event_name!: string;
  @IsEnum(SportCategory) sport_type!: SportCategory;
  @Matches(DATE) start_date!: string;
  @Optional() @Matches(DATE) end_date?: string;
  @IsString() @Length(2, 80) city!: string;
  @IsString() @Length(2, 80) state!: string;
  @IsString() @Length(2, 200) venue!: string;
  @Optional() @IsString() @Length(0, 20000) description?: string;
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
