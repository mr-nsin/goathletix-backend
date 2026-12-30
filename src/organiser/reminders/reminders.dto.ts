import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  Max,
  Min,
} from 'class-validator';

export const MAX_REMINDERS = 3;
export const MAX_DAYS_BEFORE = 30;

export class SaveRemindersDto {
  @IsBoolean() enabled!: boolean;

  @IsArray()
  @ArrayMaxSize(MAX_REMINDERS)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(MAX_DAYS_BEFORE, { each: true })
  days!: number[];
}
