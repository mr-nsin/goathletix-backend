import { Transform } from 'class-transformer';
import { IsEmail, Matches, MaxLength } from 'class-validator';

const lower = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

export class HubCodeDto {
  @Transform(lower)
  @IsEmail()
  @MaxLength(254)
  email!: string;
}

export class HubVerifyDto extends HubCodeDto {
  @Matches(/^\d{6}$/)
  code!: string;
}
