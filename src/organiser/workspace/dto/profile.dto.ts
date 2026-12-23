import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsString,
  Length,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';

const trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

/** A field that is absent is left alone; an empty string clears it (not allowed for the name). */
const sent = (_: object, v: unknown) => v !== undefined;
const sentAndFilled = (_: object, v: unknown) => v !== undefined && v !== '';

export class OrganiserProfileDto {
  @ValidateIf(sent)
  @trim()
  @IsString()
  @Length(2, 120)
  name?: string;

  @ValidateIf(sentAndFilled)
  @trim()
  @IsEmail()
  @MaxLength(160)
  contactEmail?: string;

  @ValidateIf(sentAndFilled)
  @trim()
  @Matches(/^[+0-9()\-\s]{7,20}$/, {
    message: 'contactPhone must be a phone number',
  })
  contactPhone?: string;

  @ValidateIf(sentAndFilled)
  @trim()
  @IsString()
  @MaxLength(500)
  @Matches(/^https:\/\//i, {
    message: 'websiteUrl must be a full https:// address',
  })
  websiteUrl?: string;
}
