import { ArrayMaxSize, IsArray, IsString, MaxLength } from 'class-validator';

export class SurveyResponseDto {
  /** Answers in the order of the questions shown. A blank string means skipped. */
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(600, { each: true })
  answers!: string[];
}
