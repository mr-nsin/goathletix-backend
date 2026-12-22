import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { COMMISSION_TYPES, LINK_KINDS } from './growth.logic';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class InsightsQueryDto {
  @IsOptional() @IsUUID() eventId?: string;
  @IsOptional()
  @Matches(DAY, { message: 'from must be YYYY-MM-DD' })
  from?: string;
  @IsOptional() @Matches(DAY, { message: 'to must be YYYY-MM-DD' }) to?: string;
}

export class ListLinksQueryDto {
  @IsOptional() @IsUUID() eventId?: string;
  @IsOptional() @IsIn(LINK_KINDS) kind?: string;
}

export class CreateLinkDto {
  @IsUUID() eventId!: string;
  @IsIn(LINK_KINDS) kind!: string;
  @IsString() @Length(2, 80) name!: string;
  /** Optional. Lower case letters, digits and dashes, 3 to 30 characters. Made for you when left out. */
  @IsOptional()
  @Matches(/^[a-z0-9][a-z0-9-]{2,29}$/, {
    message: 'code must be 3 to 30 lower case letters, digits or dashes',
  })
  code?: string;
  @IsOptional() @IsString() @Length(2, 80) contactName?: string;
  @IsOptional() @IsEmail() @Length(5, 160) contactEmail?: string;
  @IsOptional() @IsIn(COMMISSION_TYPES) commissionType?: string;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100000)
  commissionValue?: number;
  @IsOptional() @IsString() @Length(0, 300) note?: string;
}

export class UpdateLinkDto {
  @IsOptional() @IsString() @Length(2, 80) name?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsString() @Length(2, 80) contactName?: string;
  @IsOptional() @IsEmail() @Length(5, 160) contactEmail?: string;
  @IsOptional() @IsIn(COMMISSION_TYPES) commissionType?: string;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100000)
  commissionValue?: number;
  @IsOptional() @IsString() @Length(0, 300) note?: string;
}

export class DrawListQueryDto {
  @IsOptional() @IsUUID() eventId?: string;
}

export class RunDrawDto {
  @IsUUID() eventId!: string;
  @IsOptional() @IsString() @Length(1, 80) prizeLabel?: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(100) count!: number;
  @IsOptional() @IsUUID() ticketTypeId?: string;
  @IsOptional() @IsBoolean() checkedInOnly?: boolean;
  /** Leave out anyone who won a draw for this event earlier (redrawn winners do not count). Default false. */
  @IsOptional() @IsBoolean() excludePreviousWinners?: boolean;
}

export class RedrawDto {
  @IsOptional() @IsString() @Length(0, 200) reason?: string;
}
