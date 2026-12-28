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
  ValidateBy,
} from 'class-validator';
import { SportCategory } from '@prisma/client';
import {
  CLOCK_OR_EMPTY,
  Clearable,
  DATE,
  DATE_OR_EMPTY,
  EventPageFieldsDto,
  IsSportDetails,
  Optional,
  Url,
} from '../event-page/event-page.dto';
import { slugProblem } from '../../common/event-slug';
import { coursesProblem, type Course } from '../event-page/course.logic';

/** The chosen event link; the message says what is wrong with it. */
const IsEventSlug = () =>
  ValidateBy({
    name: 'eventSlug',
    validator: {
      validate: (value) => slugProblem(value) === null,
      defaultMessage: (args) => slugProblem(args?.value) ?? 'Invalid link',
    },
  });
const IsCourses = () =>
  ValidateBy({
    name: 'courses',
    validator: {
      validate: (value) => coursesProblem(value) === null,
      defaultMessage: (args) =>
        coursesProblem(args?.value) ?? 'Invalid courses',
    },
  });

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
  @Clearable() @IsInt() @Min(1) capacity?: number | null;
  @Optional() @IsString() @MaxLength(2000) description?: string;
  @Optional() @decorate(textList(20, 80)) includes?: string[];
  @Optional() @decorate(textList(20, 80)) excludes?: string[];
  @Clearable() @IsInt() @Min(1) @Max(50) max_per_order?: number | null;
  @Optional() @IsBoolean() is_hidden?: boolean;
  @Optional() @IsBoolean() is_sold_out?: boolean;
  @Clearable() @IsInt() @Min(0) @Max(120) min_age?: number | null;
  @Clearable() @IsInt() @Min(0) @Max(120) max_age?: number | null;
  @Optional() @Matches(DATE_OR_EMPTY) age_as_on_date?: string;
  @Optional() @decorate(textList(12, 40)) required_documents?: string[];
  @Optional() @IsString() @MaxLength(300) qualifying_standard?: string;
  @Clearable() @IsInt() @Min(1) @Max(50) team_size_min?: number | null;
  @Clearable() @IsInt() @Min(1) @Max(50) team_size_max?: number | null;
  @Optional() @IsString() @MaxLength(1000) eligibility_notes?: string;
  /** '' means open to all. */
  @Optional() @IsIn(['', 'open', 'male', 'female', 'mixed']) gender?: string;
  @Clearable()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  @Max(5000)
  distance_km?: number | null;
  @Optional() @Matches(CLOCK_OR_EMPTY) start_time?: string;
  @Clearable() @IsInt() @Min(0) @Max(10080) cutoff_minutes?: number | null;
  @Optional() @Matches(DATE_OR_EMPTY) session_starts_on?: string;
  @Optional() @Matches(DATE_OR_EMPTY) session_ends_on?: string;
  @Clearable() @IsInt() @Min(0) @Max(10_000_000) compare_at_price_inr?:
    number | null;
  @Clearable() @IsInt() @Min(0) @Max(10_000_000) deposit_inr?: number | null;
  @Clearable() @IsInt() @Min(0) @Max(365) balance_due_days?: number | null;
  @Optional()
  @IsIn(['participant', 'team', 'spectator', 'add_on', 'addon'])
  ticket_kind?: string;
  @Optional() @IsString() @MaxLength(300) team_composition?: string;
  @Url() course_map_url?: string;
  @Optional() @IsBoolean() is_timed?: boolean;
  @Optional() @IsSportDetails() sport_details?: Record<string, unknown>;
}

/** Every field an organiser may change. A published event accepts a safe subset (see OrganiserEventsService). Anything else is stripped by the global pipe. */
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

  /**
   * Edit existing ticket types (with `id`) or add new ones. A ticket type is removed only by naming it in
   * `removed_category_ids`, and only while it has no registrations (it is switched off, not erased).
   */
  @Optional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @ArrayUnique((c: CategoryDto) => c.label)
  @ValidateNested({ each: true })
  @Type(() => CategoryDto)
  categories?: CategoryDto[];

  /** Ticket types to take off the event. Refused for any type that already has registrations. */
  @Optional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsUUID('all', { each: true })
  removed_category_ids?: string[];

  /** The custom link: /events/<slug>. */
  @Optional() @IsEventSlug() slug?: string;

  /** Routes drawn on the map; the list replaces the saved one. */
  @Optional() @IsCourses() courses?: Course[];

  /** A published event's date moves only when this is true: people who registered will see the new date. */
  @Optional() @IsBoolean() confirm_date_change?: boolean;
}

export class CreateEventDto extends EventPageFieldsDto {
  @Optional() @IsEventSlug() slug?: string;
  @Optional() @IsCourses() courses?: Course[];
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
