import { IsBoolean, IsIn, IsOptional, IsUUID, Matches } from 'class-validator';

export const TRAFFIC_VIA = ['direct', 'widget'] as const;
export const TRAFFIC_SOURCES = [
  'direct',
  'search',
  'social',
  'messaging',
  'email',
  'referral',
  'other',
] as const;
export const TRAFFIC_KINDS = ['view', 'checkout', 'payment', 'booked'] as const;

/** Body of the public traffic counter. A fixed set of words and no visitor id of any kind. */
export class TrackTrafficDto {
  @IsUUID() eventId!: string;
  @IsIn(TRAFFIC_VIA) via!: string;
  @IsIn(TRAFFIC_SOURCES) source!: string;
  @IsIn(TRAFFIC_KINDS) kind!: string;
  @IsOptional() @Matches(/^[a-z0-9][a-z0-9-]{2,29}$/) ref?: string;
  /** The browser's own note that this is its first view of the event today. */
  @IsOptional() @IsBoolean() first?: boolean;
}
