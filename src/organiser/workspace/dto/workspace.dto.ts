import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

export const PRIORITIES = ['low', 'normal', 'high'] as const;
export const TASK_STATUSES = ['open', 'done'] as const;

export class ListTasksQueryDto {
  @IsOptional() @IsUUID() eventId?: string;
  @IsOptional() @IsIn(TASK_STATUSES) status?: 'open' | 'done';
}

export class CreateTaskDto {
  @trim() @IsString() @Length(1, 200) title!: string;
  @IsOptional() @IsUUID() eventId?: string;
  @IsOptional() @Matches(DATE) dueDate?: string;
  @IsOptional() @IsIn(PRIORITIES) priority?: 'low' | 'normal' | 'high';
  @IsOptional() @IsUUID() assigneeUserId?: string;
}

/** Every field optional. `null` clears a due date or an assignee. */
export class UpdateTaskDto {
  @IsOptional() @trim() @IsString() @Length(1, 200) title?: string;
  @ValidateIf((_, v) => v !== null && v !== undefined) @Matches(DATE) dueDate?:
    string | null;
  @IsOptional() @IsIn(PRIORITIES) priority?: 'low' | 'normal' | 'high';
  @IsOptional() @IsIn(TASK_STATUSES) status?: 'open' | 'done';
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsUUID()
  assigneeUserId?: string | null;
}

export class TemplateTasksDto {
  @IsOptional() @IsUUID() eventId?: string;
  /** Which starter checklist; the "before event day" one when left out. */
  @IsOptional() @IsIn(['before', 'race_day', 'after']) pack?:
    'before' | 'race_day' | 'after';
}

/** Every field optional; an empty string clears it. Addresses and colour are checked in the service. */
export class BrandingDto {
  @IsOptional() @trim() @IsString() @Length(2, 120) name?: string;
  @IsOptional() @IsString() @MaxLength(600) bio?: string;
  @IsOptional() @IsString() @MaxLength(500) logoUrl?: string;
  @IsOptional() @IsString() @MaxLength(500) faviconUrl?: string;
  @IsOptional() @IsString() @MaxLength(16) brandColor?: string;
  @IsOptional() @IsString() @MaxLength(500) websiteUrl?: string;
  @IsOptional() @IsString() @MaxLength(500) instagramUrl?: string;
  @IsOptional() @IsString() @MaxLength(500) facebookUrl?: string;
  @IsOptional() @IsString() @MaxLength(500) youtubeUrl?: string;
  @IsOptional() @IsString() @MaxLength(500) xUrl?: string;
  @IsOptional() @IsString() @MaxLength(500) linkedinUrl?: string;
  @IsOptional() @IsString() @MaxLength(500) stravaUrl?: string;
  @IsOptional() @IsString() @MaxLength(500) whatsappUrl?: string;
  @IsOptional() @IsString() @MaxLength(140) tagline?: string;
  @IsOptional() @IsString() @MaxLength(160) publicEmail?: string;
  @IsOptional() @IsString() @MaxLength(20) publicPhone?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(8)
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  galleryUrls?: string[];
}
