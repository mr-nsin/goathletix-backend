import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsString,
  IsUUID,
  Length,
  MaxLength,
  ValidateIf,
} from 'class-validator';

/** Skips validation only when the field is absent; null is still rejected. */
const Optional = () => ValidateIf((_, value) => value !== undefined);
const trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

export class CreateWaiverDto {
  @trim() @IsString() @Length(3, 120) name!: string;
  @IsString() @Length(30, 20000) body!: string;
  @Optional() @IsBoolean() required?: boolean;
  @Optional() @IsBoolean() hasMinorClause?: boolean;
  @Optional() @IsString() @MaxLength(20000) guardianBody?: string;
  @Optional() @IsBoolean() allEvents?: boolean;
  @Optional()
  @IsArray()
  @ArrayMaxSize(200)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  eventIds?: string[];
}

export class UpdateWaiverDto {
  @Optional() @trim() @IsString() @Length(3, 120) name?: string;
  @Optional() @IsString() @Length(30, 20000) body?: string;
  @Optional() @IsBoolean() required?: boolean;
  @Optional() @IsBoolean() hasMinorClause?: boolean;
  @Optional() @IsString() @MaxLength(20000) guardianBody?: string;
  @Optional() @IsBoolean() allEvents?: boolean;
  @Optional() @IsBoolean() isActive?: boolean;
  @Optional()
  @IsArray()
  @ArrayMaxSize(200)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  eventIds?: string[];
}

/** An organiser recording a paper or desk signature. Hash, version and time are set by the server. */
export class RecordSignatureDto {
  @trim() @IsString() @Length(2, 120) signerName!: string;
  @Optional() @IsIn(['participant', 'guardian']) signedAs?: string;
  @Optional() @trim() @IsString() @Length(1, 40) guardianRelation?: string;
}

/** Desk staff recording a signature: they say which version the person read. */
export class DeskSignatureDto extends RecordSignatureDto {
  @IsInt() version!: number;
}
