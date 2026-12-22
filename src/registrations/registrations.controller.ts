import {
  Body,
  CanActivate,
  Controller,
  ExecutionContext,
  HttpCode,
  Injectable,
  NotFoundException,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { timingSafeEqual } from 'crypto';
import type { Request } from 'express';
import { PublicThrottleGuard } from '../common/throttle/public-throttle.guard';
import { CreateRegistrationDto } from './dto/create-registration.dto';
import { RegistrationsService } from './registrations.service';
import { BookingFeedbackService } from './booking-feedback.service';
import { BookingFeedbackDto } from './dto/booking-feedback.dto';

/** Bookings per minute per client address (the throttle key follows TRUST_PROXY, see PublicThrottleGuard). */
export const BOOKINGS_PER_MINUTE = 10;

@Controller('registrations')
export class RegistrationsController {
  constructor(private readonly registrations: RegistrationsService) {}

  /** Book tickets: creates the order, the participants, the tickets (each with its QR code) and the answers. Free orders are confirmed at once. */
  @Post()
  @HttpCode(201)
  @UseGuards(PublicThrottleGuard)
  @Throttle({ default: { limit: BOOKINGS_PER_MINUTE, ttl: 60_000 } })
  create(@Body() dto: CreateRegistrationDto, @Req() req: Request) {
    return this.registrations.create(dto, { ip: req.ip });
  }
}

/** Feedback per minute per client address: a person rates once, so a low limit costs nobody anything. */
export const FEEDBACK_PER_MINUTE = 20;

@Controller('registrations')
export class BookingFeedbackController {
  constructor(private readonly feedback: BookingFeedbackService) {}

  /** One 1-10 rating, optional tags and a short comment for a ticket made in the last 7 days. Never blocks a booking: failures answer `{ saved: false }`. */
  @Post('feedback')
  @HttpCode(200)
  @UseGuards(PublicThrottleGuard)
  @Throttle({ default: { limit: FEEDBACK_PER_MINUTE, ttl: 60_000 } })
  submit(@Body() dto: BookingFeedbackDto) {
    return this.feedback.submit(dto);
  }
}

/**
 * The internal job key. With INTERNAL_JOB_KEY unset the internal route does not exist (404); with it set, the caller must send the
 * same value in `x-internal-key`. There is no scheduler yet, so a cron service or the owner calls it.
 */
@Injectable()
export class InternalKeyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const want = process.env.INTERNAL_JOB_KEY?.trim();
    if (!want) throw new NotFoundException();
    const req = context.switchToHttp().getRequest<Request>();
    const got = req.headers['x-internal-key'];
    const a = Buffer.from(typeof got === 'string' ? got : '');
    const b = Buffer.from(want);
    if (a.length !== b.length || !timingSafeEqual(a, b))
      throw new UnauthorizedException();
    return true;
  }
}

@Controller('internal/registrations')
@UseGuards(InternalKeyGuard)
export class InternalRegistrationsController {
  constructor(private readonly registrations: RegistrationsService) {}

  /** Gives back every seat whose payment hold has run out. */
  @Post('release-expired')
  @HttpCode(200)
  async releaseExpired() {
    return { released: await this.registrations.releaseExpiredHolds() };
  }
}
