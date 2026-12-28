import { Transform } from 'class-transformer';
import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';

export const HELP_CATEGORIES = [
  'event',
  'registrations',
  'payments',
  'account',
  'bug',
  'other',
] as const;

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class HelpRequestDto {
  @IsIn(HELP_CATEGORIES) category!: (typeof HELP_CATEGORIES)[number];

  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  subject!: string;

  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  message!: string;
}
