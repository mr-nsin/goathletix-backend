import { IsIn, IsUUID } from 'class-validator';
import { CLICK_KINDS } from './click-tracking.logic';

/** Body of the public click counter. Only these two fields; anything else is stripped. */
export class TrackClickDto {
  @IsUUID() eventId!: string;
  @IsIn(CLICK_KINDS) kind!: string;
}
