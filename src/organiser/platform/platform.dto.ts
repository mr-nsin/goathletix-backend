import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsIn,
  IsString,
  Length,
} from 'class-validator';

/** The scopes an organiser API key may carry. Only read-only scopes are allowed today. */
export const READ_SCOPES = [
  'events.read',
  'participants.read',
  'results.read',
] as const;
export type ApiKeyScope = (typeof READ_SCOPES)[number];

export class CreateApiKeyDto {
  @IsString() @Length(2, 80) name!: string;
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsIn(READ_SCOPES, { each: true })
  scopes!: ApiKeyScope[];
}
