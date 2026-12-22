import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CreateDomainDto {
  /** Cleaned and checked by validateHostname. */
  @IsString()
  @MaxLength(1000)
  hostname!: string;

  /** Leave out for the organiser page; set it to open one event at the domain root. */
  @IsOptional()
  @IsUUID()
  eventId?: string;
}

export class ResolveDomainDto {
  @IsString()
  @MaxLength(300)
  host!: string;

  /** Asks whether this event may be shown on the host. */
  @IsOptional()
  @IsUUID()
  event?: string;
}
