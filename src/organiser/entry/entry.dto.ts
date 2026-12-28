import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class ApplyDto {
  @Transform(trim) @IsString() @Length(2, 80) name!: string;
  @Transform(trim) @IsEmail() @MaxLength(160) email!: string;
  @Transform(trim)
  @Matches(/^[0-9+ ()-]{8,20}$/, { message: 'Enter a mobile number' })
  phone!: string;
  @IsOptional() @IsUUID() category_id?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(500) note?: string;
}

export class DecideApplicationDto {
  @IsIn(['approved', 'rejected']) status!: 'approved' | 'rejected';
}

export class SaveOnSpotDto {
  @IsBoolean() enabled!: boolean;
  /** Makes a new link and stops the old one. */
  @IsOptional() @IsBoolean() renew?: boolean;
}
