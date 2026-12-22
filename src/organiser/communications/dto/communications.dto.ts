import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsObject,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

/** Skips validation only when the field is absent; null is still rejected. */
const Optional = () => ValidateIf((_, value) => value !== undefined);

export const BROADCAST_CHANNELS = [
  'email',
  'sms',
  'whatsapp',
  'in_app',
] as const;
/** Followers, waitlist and interested need tables that do not exist yet, so they are not accepted. */
export const BROADCAST_AUDIENCES = ['registrants', 'checked_in'] as const;
export const SEGMENT_STATUSES = [
  'reserved',
  'confirmed',
  'checked_in',
  'no_show',
] as const;
export const LOG_STATUSES = [
  'queued',
  'sent',
  'delivered',
  'failed',
  'skipped',
  'bounced',
] as const;

export class SegmentDto {
  @Optional() @IsUUID() ticketCategoryId?: string;
  @Optional() @IsUUID() divisionId?: string;
  @Optional() @IsIn(SEGMENT_STATUSES) status?: string;
}

export class BroadcastDto {
  @IsIn(BROADCAST_CHANNELS) channel!: string;
  @IsIn(BROADCAST_AUDIENCES) audience!: string;
  @Optional()
  @IsObject()
  @ValidateNested()
  @Type(() => SegmentDto)
  segment?: SegmentDto;
  @Optional() @IsString() @MaxLength(300) subject?: string;
  @IsString() @Length(1, 4000) body!: string;
  @Optional() @IsISO8601() scheduledAt?: string;
}

const toBool = () =>
  Transform(({ value }: { value: unknown }) =>
    value === 'true' || value === true
      ? true
      : value === 'false' || value === false
        ? false
        : value,
  );

export class BroadcastsQueryDto {
  @Optional() @IsUUID() eventId?: string;
  @Optional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @Optional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

export class NotificationLogQueryDto {
  @Optional() @IsUUID() eventId?: string;
  @Optional() @IsUUID() broadcastId?: string;
  @Optional() @IsIn(BROADCAST_CHANNELS) channel?: string;
  @Optional() @IsIn(LOG_STATUSES) status?: string;
  @Optional() @IsISO8601() from?: string;
  @Optional() @IsISO8601() to?: string;
  @Optional() @toBool() @IsBoolean() reveal?: boolean;
  @Optional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @Optional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

export const MESSAGE_STATUS_FILTERS = [
  ...LOG_STATUSES,
  'skipped_unsubscribed',
] as const;

/** What each participant was sent (reads notification_log; the recipient address is never returned). */
export class MessagesQueryDto {
  @Optional() @IsUUID() ticketId?: string;
  @Optional() @IsIn(BROADCAST_CHANNELS) channel?: string;
  @Optional() @IsIn(MESSAGE_STATUS_FILTERS) status?: string;
  @Optional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @Optional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

export class MessagesSummaryQueryDto {
  @Optional() @IsUUID() eventId?: string;
}
