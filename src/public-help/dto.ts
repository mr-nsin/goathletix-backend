import {
  Allow,
  IsEmail,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

/** Deliberately loose: a badly formed value must get the same answer as a wrong one (see FindTicketService). */
export class FindTicketDto {
  @Allow() registrationId?: unknown;
  @Allow() contact?: unknown;
}

export class AskQuestionDto {
  @IsString() @MaxLength(80) name!: string;
  @IsEmail({}, { message: 'Enter an email like name@example.com' })
  @MaxLength(160)
  email!: string;
  @IsString() @MaxLength(1000) message!: string;
  /** Honeypot: people never see it. */
  @IsOptional() @IsString() @MaxLength(200) website?: string;
}
