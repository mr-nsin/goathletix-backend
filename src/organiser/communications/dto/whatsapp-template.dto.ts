import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsString,
  Length,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  WHATSAPP_CATEGORIES,
  WHATSAPP_LIMITS,
  WHATSAPP_STATUSES,
} from '../whatsapp-template.logic';

/** Skips validation only when the field is absent; null is still checked. */
const Optional = () => ValidateIf((_, value) => value !== undefined);

export class WhatsappButtonDto {
  @IsString() @Length(1, WHATSAPP_LIMITS.buttonLabel) label!: string;
}

export class CreateWhatsappTemplateDto {
  @IsString() @Length(2, WHATSAPP_LIMITS.name) name!: string;
  @Optional() @IsIn(WHATSAPP_CATEGORIES) category?: string;
  @Optional() @IsString() @MaxLength(WHATSAPP_LIMITS.header) header?: string;
  @IsString() @Length(1, WHATSAPP_LIMITS.body) body!: string;
  @Optional() @IsString() @MaxLength(WHATSAPP_LIMITS.footer) footer?: string;
  @Optional()
  @IsArray()
  @ArrayMaxSize(WHATSAPP_LIMITS.buttons)
  @ValidateNested({ each: true })
  @Type(() => WhatsappButtonDto)
  buttons?: WhatsappButtonDto[];
  @Optional() @IsIn(WHATSAPP_STATUSES) status?: string;
}

export class UpdateWhatsappTemplateDto {
  @Optional() @IsString() @Length(2, WHATSAPP_LIMITS.name) name?: string;
  @Optional() @IsIn(WHATSAPP_CATEGORIES) category?: string;
  @Optional() @IsString() @MaxLength(WHATSAPP_LIMITS.header) header?: string;
  @Optional() @IsString() @Length(1, WHATSAPP_LIMITS.body) body?: string;
  @Optional() @IsString() @MaxLength(WHATSAPP_LIMITS.footer) footer?: string;
  @Optional()
  @IsArray()
  @ArrayMaxSize(WHATSAPP_LIMITS.buttons)
  @ValidateNested({ each: true })
  @Type(() => WhatsappButtonDto)
  buttons?: WhatsappButtonDto[];
  @Optional() @IsIn(WHATSAPP_STATUSES) status?: string;
}
