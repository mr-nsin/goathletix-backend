import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { FEEDBACK_COMMENT_MAX } from '../booking-feedback.logic';

export class BookingFeedbackDto {
  @IsUUID() ticketId!: string;

  @Type(() => Number) @IsInt() @Min(1) @Max(5) rating!: number;

  @IsOptional() @IsString() @MaxLength(FEEDBACK_COMMENT_MAX) comment?: string;
}
