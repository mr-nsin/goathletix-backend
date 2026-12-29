import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  ArrayMaxSize,
  ArrayMinSize,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class ManualPersonDto {
  @IsString()
  @MaxLength(120)
  fullName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(254)
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  gender?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  birthDate?: string;
}

export class ManualParticipantDto {
  @IsObject()
  @ValidateNested()
  @Type(() => ManualPersonDto)
  person!: ManualPersonDto;

  @IsUUID()
  ticketId!: string;

  @IsOptional()
  @IsUUID()
  divisionId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  team?: string;

  @IsIn(['free', 'offline_paid', 'pending'])
  paymentMode!: 'free' | 'offline_paid' | 'pending';

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10000000)
  amountInr!: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

/** Rows are validated one by one in the service so each problem is reported with its row number. */
export class ImportParticipantsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  rows!: unknown[];

  @IsOptional()
  @IsBoolean()
  allOrNothing?: boolean;

  /** Where the file came from, shown in the upload history. */
  @IsOptional()
  @IsIn(['townscript', 'indiarunning', 'insider', 'goathletix', 'other'])
  source?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  fileName?: string;
}
