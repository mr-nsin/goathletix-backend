import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  FEEDBACK_COMMENT_MAX,
  FEEDBACK_MAX_TAGS,
  FEEDBACK_TAGS,
} from '../booking-feedback.logic';

export class BookingFeedbackDto {
  @IsUUID() ticketId!: string;

  @Type(() => Number) @IsInt() @Min(1) @Max(10) rating!: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(FEEDBACK_MAX_TAGS)
  @ArrayUnique()
  @IsIn(FEEDBACK_TAGS, { each: true })
  tags?: string[];

  @IsOptional() @IsString() @MaxLength(FEEDBACK_COMMENT_MAX) comment?: string;
}
