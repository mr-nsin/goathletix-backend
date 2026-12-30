import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
} from 'class-validator';

/** No quoted local parts: a quote or backslash in an address breaks filters built from it. */
const PLAIN_ADDRESS = /^[^"\\]*$/;
const lower = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

export class HubCodeDto {
  @Transform(lower)
  @IsEmail()
  @MaxLength(254)
  @Matches(PLAIN_ADDRESS)
  email!: string;
}

export class HubVerifyDto extends HubCodeDto {
  @Matches(/^\d{6}$/)
  code!: string;
}

export class HubUpdateDto {
  @Matches(/^[a-f0-9]{1,64}$/)
  ticketToken!: string;

  @IsOptional()
  @IsString()
  @Length(2, 120)
  name?: string;

  @IsOptional()
  @Transform(lower)
  @IsEmail()
  @MaxLength(254)
  @Matches(PLAIN_ADDRESS)
  email?: string;

  @IsOptional()
  @Matches(/^\+?[0-9 -]{10,16}$/)
  phone?: string;
}
