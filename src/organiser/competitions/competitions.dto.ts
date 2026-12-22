import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export const RESULT_STATUSES = ['finished', 'dnf', 'dns', 'dsq'] as const;
export type ResultStatus = (typeof RESULT_STATUSES)[number];

const trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

export class ResultRowDto {
  @IsOptional() @trim() @IsString() @MaxLength(20) bib?: string;
  @IsOptional() @trim() @IsString() @MaxLength(160) attendeeName?: string;
  @IsOptional() @trim() @IsString() @MaxLength(120) category?: string;
  @IsOptional() @IsUUID() divisionId?: string;
  @IsOptional() @IsInt() @Min(0) finishTimeMs?: number;
  @IsOptional() @IsIn(RESULT_STATUSES) status?: ResultStatus;
}

export class UploadResultsDto {
  @IsArray()
  @ArrayMaxSize(10000)
  @ValidateNested({ each: true })
  @Type(() => ResultRowDto)
  rows!: ResultRowDto[];
}

export class ListResultsQueryDto {
  @IsOptional() @IsString() @MaxLength(120) category?: string;
  @IsOptional() @IsUUID() divisionId?: string;
}

export class JoinWaitlistDto {
  @trim() @IsString() @Length(1, 160) name!: string;
  @trim() @IsEmail() @MaxLength(160) email!: string;
  @IsOptional() @trim() @IsString() @MaxLength(32) phone?: string;
  @IsUUID() ticketTypeId!: string;
}

export class ListWaitlistQueryDto {
  @IsOptional()
  @IsIn(['waiting', 'promoted', 'cancelled', 'expired'])
  status?: 'waiting' | 'promoted' | 'cancelled' | 'expired';
  @IsOptional() @IsUUID() ticketTypeId?: string;
}

export class AddTeamMemberDto {
  @trim() @IsString() @Length(1, 120) memberName!: string;
  @IsOptional() @IsInt() @Min(0) @Max(120) age?: number;
  @IsOptional() @trim() @IsString() @MaxLength(20) gender?: string;
  @IsOptional() @trim() @IsString() @MaxLength(20) bib?: string;
  @IsOptional() @trim() @IsString() @MaxLength(80) position?: string;
}
