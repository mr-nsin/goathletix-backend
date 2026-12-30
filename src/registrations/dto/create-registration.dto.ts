import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { ID_PROOF_REF } from '../../uploads/id-proof';

const PHONE = /^[+\d][\d\s-]{8,16}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** No quoted local parts: a quote or backslash in an address breaks filters built from it. */
const PLAIN_ADDRESS = /^[^"\\]*$/;

export class BuyerDto {
  @IsString() @Length(2, 100) name!: string;
  @IsEmail() @Matches(PLAIN_ADDRESS) @Length(5, 160) email!: string;
  @Matches(PHONE, { message: 'phone must be a mobile number' }) phone!: string;
}

export class ParticipantDto {
  @IsString() @Length(2, 100) full_name!: string;
  @IsOptional()
  @IsEmail()
  @Matches(PLAIN_ADDRESS)
  @Length(5, 160)
  email?: string;
  @IsOptional()
  @Matches(PHONE, { message: 'phone must be a mobile number' })
  phone?: string;
  @IsIn(['female', 'male', 'non_binary', 'prefer_not_to_say']) gender!: string;
  @Matches(DATE, { message: 'birth_date must be YYYY-MM-DD' })
  birth_date!: string;
}

export class SeatDto {
  @IsUUID() category_id!: string;
  @ValidateNested() @Type(() => ParticipantDto) participant!: ParticipantDto;
  /** Answers keyed by field_key: the organiser's own questions, and the built-in ones (see BUILT_IN_FIELDS). */
  @IsOptional() @IsObject() answers?: Record<string, unknown>;
  /** One of the event's divisions (see `divisions` in GET /events/:id/details). Required when the event has divisions that fit this participant. */
  @IsOptional() @IsUUID() division_id?: string;
  /** Optional extras the organiser sells with a ticket (ids of the event's add-on fee items). Priced on the server. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsUUID(undefined, { each: true })
  addons?: string[];
  /** The file name from POST /events/:id/id-proof, for events that ask for one. */
  @IsOptional()
  @Matches(ID_PROOF_REF, { message: 'id_proof is not a valid upload' })
  id_proof?: string;
  /** Team entries only: the team's name and head count. */
  @IsOptional() @IsString() @Length(2, 60) team_name?: string;
  @IsOptional() @IsInt() @Min(1) @Max(50) team_size?: number;
}

export class WaiverAcceptanceDto {
  @IsUUID() waiver_id!: string;
  /** The version the buyer read. If the organiser has changed the text since, the booking is refused so nobody signs text they did not see. */
  @IsOptional() @IsInt() @Min(1) version?: number;
}

export class CreateRegistrationDto {
  @IsUUID() event_id!: string;
  @ValidateNested() @Type(() => BuyerDto) buyer!: BuyerDto;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => SeatDto)
  seats!: SeatDto[];
  /** What the page showed the buyer. If the real total differs (a price tier changed), the booking is refused so nobody pays an unexpected amount. */
  @IsOptional() @IsInt() @Min(0) expected_total_inr?: number;
  /** One per checkout attempt: a retried request returns the same order. */
  @IsOptional() @IsString() @Length(8, 80) idempotency_key?: string;
  /** A discount or access code. Checked on the server; the buyer's total is recomputed from it. */
  @IsOptional() @IsString() @Length(1, 40) coupon_code?: string;
  /** A member code for a member discount (organiser rule). Checked on the server. */
  @IsOptional() @IsString() @Length(1, 40) member_code?: string;
  /** The waivers the buyer accepted (see GET /events/:id/waivers). Every required waiver must be listed. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => WaiverAcceptanceDto)
  accepted_waivers?: WaiverAcceptanceDto[];
  /** Answers to the pre-event survey, in the order of its questions (`survey.questions` in GET /events/:id/details). All optional. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  survey_answers?: string[];
  /** Cloudflare Turnstile token. Only read when the operator has set CAPTCHA_SECRET. */
  @IsOptional() @IsString() @Length(1, 2048) captcha_token?: string;
  /** The private link of an approved application (approval-based entry). */
  @IsOptional() @IsString() @Length(32, 64) application_token?: string;
  /** The event's on-spot desk link: books although online sales are closed. */
  @IsOptional() @IsString() @Length(32, 64) onspot_token?: string;
  /** The `?ref=` code of a tracking link the visitor arrived through. Ignored unless it is an active link of this event. */
  @IsOptional() @IsString() @Length(1, 40) ref?: string;
}
