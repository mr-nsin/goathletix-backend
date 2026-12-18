import { IsBoolean, IsString, Length, Matches } from 'class-validator';
import { DATE, Optional, trim } from '../event-page/event-page.dto';

/** Cancelling a published event: a reason is required and is shown to the organiser team in the audit log. */
export class CancelEventDto {
  @trim() @IsString() @Length(5, 500) reason!: string;
}

/** Moving a published event to a new date. */
export class PostponeEventDto {
  @Matches(DATE) new_start_date!: string;
  /** Defaults to the new start date plus the length of the original event. */
  @Optional() @Matches(DATE) new_end_date?: string;
  @Optional() @trim() @IsString() @Length(0, 500) reason?: string;
  /** Keep selling tickets while the event is postponed. Default: sales stop. */
  @Optional() @IsBoolean() keep_sales_open?: boolean;
}
