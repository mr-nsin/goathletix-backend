import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  Optional,
  UnprocessableEntityException,
} from '@nestjs/common';
import { isIP } from 'net';
import { NotifyService } from '../common/mail/notify.service';
import { SupabaseService } from '../supabase.service';
import { isMissingColumn } from '../organiser/event-page/event-page.logic';
import {
  mergeWaiverText,
  sha256Hex,
} from '../organiser/waivers/waivers.service';
import { CreateRegistrationDto } from './dto/create-registration.dto';
import { attributeOrder } from '../organiser/growth/attribution';
import {
  bestRule,
  combineDiscounts,
  memberCodeKnown,
} from '../organiser/discounts/discounts.logic';
import { loadDiscountRules } from '../organiser/discounts/discounts.service';
import {
  abandonOrder,
  confirmOrder,
  holdMinutes,
  isMissingFunction,
  releaseExpired,
} from './registration-lifecycle';
import {
  LIMITS,
  SlidingWindow,
  phoneKey,
  tooMany,
  verifyCaptcha,
} from './registration-abuse';
import {
  buildAnswers,
  isIsoDate,
  istToday,
  newQrToken,
  qrPayload,
  qrSvg,
  unitPrice,
  type FormFieldRow,
} from './registrations.logic';
import {
  DEFAULT_SALE_SETTINGS,
  ageOnDay,
  categoryRefusal,
  couponDiscount,
  couponRefusal,
  eventRefusal,
  buyerFeePct,
  orderMoney,
  settingsRefusal,
  waiverRefusal,
  type CouponRow,
  type FeeItem,
  type Refusal,
  type SaleCategory,
  type SaleSettings,
  type WaiverRef,
} from './sale-rules';
import {
  approvedApplication,
  assertOnSpot,
  claimApplication,
} from './entry-gate';
import type { CategoryRow } from './registrations.logic';
import {
  divisionProblem,
  surveyQuestions,
  surveyRows,
  teamProblem,
  type DivisionRow,
  type TeamTicket,
} from './registration-config';
import { requiresIdProof } from '../uploads/id-proof';
import { addonLineName, bundleContents, salesEndAt } from './sales-extras';
import { DOCUMENT_BUCKET } from '../uploads/uploads.service';

interface EventRow {
  id: string;
  organizer_id: string | null;
  event_name: string;
  city: string | null;
  start_date: string | null;
  end_date: string | null;
  status: string;
  registration_opens_at: string | null;
  registration_closes_at: string | null;
  max_tickets_per_order: number;
  tax_mode: string | null;
  gst_rate: number | null;
  ticketing_mode: string;
  fee_paid_by?: string | null;
  platform_fee_pct?: number | string | null;
}

interface AddonLine {
  seat: number;
  fee_item_id: string;
  name: string;
  amount_inr: number;
}

type SaleCat = CategoryRow & SaleCategory & TeamTicket;

interface WaiverRow extends WaiverRef {
  body: string;
  guardian_body: string | null;
  has_minor_clause: boolean;
  applies_to_all_events: boolean;
}

export interface RegistrationResult {
  order_id: string;
  order_number: string;
  /** The order: `paid` for a free booking (confirmed at once), `pending_payment` for a paid one. */
  status: string;
  total_inr: number;
  repeat: boolean;
  /** `confirmed` (free: the QR code works now) or `reserved` (paid: held until payment or the hold runs out). */
  ticket_status?: 'confirmed' | 'reserved';
  /** Paid orders: when the held seats are given back if nobody has paid. */
  hold_until?: string | null;
  hold_minutes?: number | null;
  tickets: {
    id: string;
    ticket_number: string;
    qr_payload: string;
    qr_svg: string;
    participant_id?: string;
  }[];
}

/** Who is asking, as far as the limits care. */
export interface RequestContext {
  ip?: string;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CATEGORY_COLUMNS =
  'id, label, gender, capacity, slots_taken, price_inr, min_age, max_age, is_hidden, is_sold_out, sales_start_at, sales_end_at, max_per_order, age_as_on_date, team_size_min, team_size_max, event_price_tiers(id, label, price_inr, valid_from, valid_until)';
const SWEEP_EVERY_MS = 20_000;

const isMissingTable = (e: { code?: string; message?: string } | null) =>
  Boolean(e) &&
  (e?.code === '42P01' ||
    e?.code === 'PGRST205' ||
    /relation .* does not exist|could not find the table/i.test(
      e?.message ?? '',
    ));

/**
 * Books tickets (POST /registrations). The server decides everything that matters and trusts nothing from the page but what the
 * buyer typed. In order it: checks the abuse limits and the optional captcha; loads the event, its settings, ticket types, fees,
 * waivers and the code; applies every switch the organiser has (event open, ended, registration open / restricted / by application,
 * each ticket type's on/off, hidden, sold out, sales window and per-order limit, age as on its date, the event's per-order limit,
 * the discount code, required waivers); checks each participant against their ticket type and each answer against the organiser's
 * questions; computes prices, fees, tax and totals itself; makes the QR tokens; writes the whole booking in ONE database call
 * (create_registration, migration 0027) so a booking is complete or absent and the last seat goes to one buyer; then finishes it:
 * waiver signatures, the coupon redemption, and either confirms it (a free order is paid and its tickets confirmed at once) or
 * puts a hold on the seats (a paid order stays `pending_payment` until an organiser marks it paid or the hold runs out).
 *
 * Payments are not live (ADR-007): when a payment provider is added it calls confirmOrder (registration-lifecycle.ts) the same way.
 */
@Injectable()
export class RegistrationsService {
  private readonly logger = new Logger(RegistrationsService.name);
  private readonly perEmail = new SlidingWindow(
    LIMITS.perEmailPerHour,
    60 * 60_000,
  );
  private readonly perEvent = new SlidingWindow(
    LIMITS.perEventPerMinute,
    60_000,
  );
  private lastSweep = new Map<string, number>();
  private readonly warnedMissing = new Set<string>();

  constructor(
    private readonly supabase: SupabaseService,
    @Optional() private readonly notify?: NotifyService,
  ) {}

  async create(
    dto: CreateRegistrationDto,
    ctx: RequestContext = {},
  ): Promise<RegistrationResult> {
    const client = this.supabase.client;
    if (!UUID_REGEX.test(dto.event_id))
      throw new NotFoundException('Event not found');

    // Abuse limits first: they cost no database call. (The per-IP limit is the guard on the controller.)
    const verdict = await verifyCaptcha(dto.captcha_token, ctx.ip);
    if (verdict === 'missing')
      throw new BadRequestException('Complete the human check to book');
    if (verdict === 'failed')
      throw new ForbiddenException(
        'The human check failed. Reload the page and try again',
      );
    if (verdict === 'unavailable')
      throw new ForbiddenException(
        'We could not run the human check. Please try again in a minute',
      );
    const email = dto.buyer.email.trim().toLowerCase();
    if (!this.perEmail.take(email))
      throw tooMany(
        'This email address has made too many bookings in the last hour. Try again later',
      );
    if (!this.perEvent.take(dto.event_id))
      throw tooMany(
        'This event is getting a lot of bookings right now. Try again in a minute',
      );

    // Same visibility rule as the event page: the service role bypasses RLS, so public + published is enforced here.
    const { data: ev, error: evErr } = await client
      .from('events')
      .select(
        'id, organizer_id, event_name, city, start_date, end_date, status, registration_opens_at, registration_closes_at, max_tickets_per_order, tax_mode, gst_rate, ticketing_mode, fee_paid_by, platform_fee_pct',
      )
      .eq('id', dto.event_id)
      .eq('visibility', 'public')
      .eq('publication_status', 'published')
      .maybeSingle<EventRow>();
    if (evErr) this.fail('event', evErr);
    if (!ev) throw new NotFoundException('Event not found');
    if (ev.ticketing_mode !== 'platform')
      throw new UnprocessableEntityException(
        "This event sells tickets on the organiser's own site",
      );
    const now = new Date();
    const today = istToday(now);
    this.refuseIf(eventRefusal(ev, today));
    // The on-spot desk link works when online sales do not: dates, switches and sales windows are skipped, stock is not.
    const desk = dto.onspot_token
      ? await assertOnSpot(client, ev.id, dto.onspot_token)
      : false;
    if (!desk) {
      ev.registration_closes_at =
        (await salesEndAt(client, ev.id)) ?? ev.registration_closes_at;
      if (ev.registration_opens_at && new Date(ev.registration_opens_at) > now)
        throw new UnprocessableEntityException(
          'Registration has not opened yet',
        );
      if (
        ev.registration_closes_at &&
        new Date(ev.registration_closes_at) < now
      )
        throw new UnprocessableEntityException('Registration has closed');
    }
    const settings = await this.saleSettings(client, ev.id);
    const application =
      !desk && settings.application_based && dto.application_token
        ? await approvedApplication(client, ev.id, {
            application_token: dto.application_token,
            idempotency_key: dto.idempotency_key,
            buyer: dto.buyer,
            seats: dto.seats,
          })
        : null;
    this.refuseIf(
      settingsRefusal({
        ...settings,
        ...(application ? { application_based: false } : {}),
        ...(desk
          ? {
              registration_open: true,
              restricted: false,
              application_based: false,
            }
          : {}),
      }),
    );
    if (dto.seats.length > ev.max_tickets_per_order)
      throw new UnprocessableEntityException(
        `At most ${ev.max_tickets_per_order} tickets per order`,
      );

    // Seats of abandoned paid orders come back before availability is judged.
    await this.sweep(client, ev.id);

    const [cats, fields, fees, waivers, divisions, survey] = await Promise.all([
      this.categories(client, ev.id),
      this.formFields(client, ev.id),
      this.feeItems(client, ev.id),
      this.waiversFor(client, ev),
      this.divisions(client, ev.id),
      this.surveyQuestions(client, ev.id),
    ]);
    if (cats.error) this.fail('categories', cats.error);
    if (fields.error) this.fail('form fields', fields.error);
    const byId = new Map((cats.data ?? []).map((c) => [c.id, c]));

    const coupon = await this.coupon(client, ev.id, dto.coupon_code, settings);

    // Ticket-type rules, once per type with the number of seats asked for.
    const perCat = new Map<string, number>();
    for (const seat of dto.seats)
      perCat.set(seat.category_id, (perCat.get(seat.category_id) ?? 0) + 1);
    for (const [id, n] of perCat) {
      const cat = byId.get(id);
      if (!cat) continue; // reported with the participant below
      const refusal = categoryRefusal(
        desk ? { ...cat, sales_start_at: null, sales_end_at: null } : cat,
        n,
        now,
        coupon?.unlocks_category_id === cat.id,
      );
      if (refusal) {
        throw this.refusal(
          {
            ...refusal,
            ...(refusal.code === 'SOLD_OUT' ? { code: 'SOLD_OUT' } : {}),
          },
          cat.id,
        );
      }
    }

    const eventDay = ev.start_date ?? today;
    const problems: string[] = [];
    const survey_ = surveyRows(survey, dto.survey_answers);
    if (survey_.error) problems.push(survey_.error);
    const prices: number[] = [];
    const bundles = dto.seats.some((s) => s.addons?.length)
      ? await bundleContents(client, ev.id)
      : new Map<string, string[]>();
    const addonOffer = new Map(
      (fees ?? [])
        .filter((f) => f.kind === 'addon' && f.is_active && f.id)
        .map((f) => [f.id as string, f]),
    );
    const addons: AddonLine[] = [];

    const tickets = dto.seats.map((seat, i) => {
      const who = `Participant ${i + 1}`;
      const cat = byId.get(seat.category_id);
      if (!cat) {
        problems.push(`${who}: that ticket category is not part of this event`);
        return null;
      }
      const price = unitPrice(cat, today);
      if (!price) {
        problems.push(`${who}: ${cat.label} is not on sale`);
        return null;
      }
      const p = seat.participant;
      let division: DivisionRow | null = null;
      if (!isIsoDate(p.birth_date) || p.birth_date >= today)
        problems.push(`${who}: enter a real date of birth`);
      else {
        const age = ageOnDay(p.birth_date, cat, eventDay);
        if (
          (cat.min_age !== null && age < cat.min_age) ||
          (cat.max_age !== null && age > cat.max_age)
        )
          problems.push(`${who}: ${cat.label} is not open to age ${age}`);
        const d = divisionProblem(divisions, seat.division_id, age, p.gender);
        if (d.problem) problems.push(`${who}: ${d.problem}`);
        division = d.division;
      }
      const team = teamProblem(cat, seat.team_name, seat.team_size);
      if (team.problem) problems.push(`${who}: ${team.problem}`);
      if (
        (cat.gender === 'female' || cat.gender === 'male') &&
        p.gender !== cat.gender
      )
        problems.push(`${who}: ${cat.label} is for ${cat.gender} participants`);

      const answers = buildAnswers(
        fields.data ?? [],
        cat.id,
        seat.answers ?? {},
      );
      problems.push(...answers.errors.map((e) => `${who}: ${e}`));

      for (const id of new Set(seat.addons ?? [])) {
        const item = addonOffer.get(id);
        if (!item)
          problems.push(`${who}: that add-on is not offered for this event`);
        else
          addons.push({
            seat: i,
            fee_item_id: id,
            name: addonLineName(item.name, bundles.get(id)),
            amount_inr: item.amount_inr,
          });
      }

      prices.push(price.price);
      const token = newQrToken();
      const payload = qrPayload(token);
      return {
        category_id: cat.id,
        price_tier_id: price.tierId,
        price_inr: price.price,
        qr_token: token,
        qr_payload: payload,
        qr_svg: qrSvg(payload),
        participant: {
          full_name: p.full_name.trim(),
          email: p.email?.trim() || null,
          phone: p.phone?.trim() || null,
          gender: p.gender,
          birth_date: p.birth_date,
        },
        answers: [...answers.rows, ...survey_.rows],
        division_id: division?.id ?? null,
        team_name: team.name,
        team_size: team.size,
      };
    });

    if (problems.length)
      throw new BadRequestException({
        message: 'Some details need fixing',
        problems,
      });

    this.refuseIf(waiverRefusal(waivers, dto.accepted_waivers));

    // Discounts: the organiser's group or member rule, then the discount code (see discounts.logic.ts).
    const rules = await loadDiscountRules(this.supabase, ev.id);
    if (rules === null) this.fail('discount rules', {});
    if (dto.member_code?.trim() && !memberCodeKnown(rules, dto.member_code))
      throw new UnprocessableEntityException(
        'That member code is not valid for this event',
      );
    const auto = bestRule(
      rules,
      tickets.map((t) => ({
        price: t!.price_inr,
        email: t!.participant.email,
      })),
      dto.member_code,
    );

    // The discount code: what it covers, what it takes off.
    let couponAt: ((p: number[]) => number) | null = null;
    if (coupon) {
      const seatsAt = (p: number[]) =>
        tickets.map((t, i) => ({
          category_id: t!.category_id,
          price: p[i],
        }));
      const bad = couponRefusal(
        coupon,
        prices.reduce((n, p) => n + p, 0),
        now,
      );
      if (bad) this.refuseIf(bad);
      if (
        couponDiscount(coupon, seatsAt(prices)) <= 0 &&
        coupon.unlocks_category_id === null
      )
        throw new UnprocessableEntityException(
          'That discount code does not apply to the tickets you chose',
        );
      couponAt = (p) => couponDiscount(coupon, seatsAt(p));
    }
    const off = combineDiscounts(prices, auto, couponAt);
    const discount = off.perSeat.reduce((n, x) => n + x, 0);
    // A code that gave way to a better rule is not used up, unless it is what unlocked a ticket type.
    const usedCoupon =
      coupon && (off.couponAmount > 0 || coupon.unlocks_category_id !== null)
        ? coupon
        : null;
    const totals = orderMoney(
      prices,
      ev.tax_mode,
      ev.gst_rate,
      discount,
      fees,
      buyerFeePct(ev),
      addons.reduce((n, a) => n + a.amount_inr, 0),
    );
    if (addons.length) await this.assertAddonsStored(client);
    if (!desk && (await requiresIdProof(client, ev.id)))
      await this.assertIdProofs(client, ev.id, dto.seats);
    const order = {
      ...totals,
      coupon_code: usedCoupon ? usedCoupon.code : null,
    };

    if (
      dto.expected_total_inr !== undefined &&
      dto.expected_total_inr !== totals.total_inr
    ) {
      throw new ConflictException({
        code: 'PRICE_CHANGED',
        message: 'The price changed since you opened checkout',
        total_inr: totals.total_inr,
        breakdown: { ...totals, discount_label: off.label },
      });
    }

    // A paid booking holds seats without payment: one contact may not pile up unpaid holds.
    if (totals.total_inr > 0)
      await this.assertUnpaidCap(
        client,
        ev.id,
        email,
        dto.buyer.phone,
        dto.seats.length,
      );

    const rpc = await client.rpc('create_registration', {
      p: {
        event_id: ev.id,
        idempotency_key: dto.idempotency_key ?? null,
        buyer: {
          name: dto.buyer.name.trim(),
          email: dto.buyer.email.trim(),
          phone: dto.buyer.phone.trim(),
        },
        order,
        tickets,
      },
    });
    if (rpc.error) {
      const error = rpc.error;
      const msg = error.message ?? '';
      if (msg.startsWith('SOLD_OUT:'))
        throw new ConflictException({
          code: 'SOLD_OUT',
          message: 'That category has sold out',
          category_id: msg.slice(9),
        });
      if (msg.startsWith('BAD_CATEGORY:'))
        throw new BadRequestException(
          'That ticket category is not part of this event',
        );
      this.fail('create_registration', error);
    }
    const result = rpc.data as RegistrationResult;
    if (
      application &&
      !result.repeat &&
      !(await claimApplication(client, application, result.order_id))
    ) {
      await abandonOrder(client, this.logger, result.order_id);
      throw new ConflictException('This approval has already been used');
    }
    if (dto.ref && !result.repeat)
      await attributeOrder(this.supabase, ev.id, result.order_id, dto.ref);
    return this.finish(client, result, {
      ev,
      dto,
      coupon: usedCoupon,
      couponAmount: off.couponAmount,
      seatDiscounts: off.perSeat,
      waivers,
      tickets,
      addons,
      ip: ctx.ip,
      desk,
    });
  }

  /**
   * Gives back the seats whose hold has run out. Called before every booking (at most every 20 seconds per event) and by the
   * guarded internal route, because no scheduler is available. Returns the number of tickets released.
   */
  async releaseExpiredHolds(eventId?: string): Promise<number> {
    return releaseExpired(this.supabase.client, this.logger, eventId);
  }

  private async sweep(client: SupabaseService['client'], eventId: string) {
    const last = this.lastSweep.get(eventId) ?? 0;
    if (Date.now() - last < SWEEP_EVERY_MS) return;
    this.lastSweep.set(eventId, Date.now());
    try {
      await releaseExpired(client, this.logger, eventId);
    } catch (err) {
      this.logger.error(`release expired holds failed: ${String(err)}`);
    }
  }

  /** After the booking is written: signatures, coupon, then confirm (free) or hold (paid). A failure here undoes the booking. */
  private async finish(
    client: SupabaseService['client'],
    result: RegistrationResult,
    c: {
      ev: EventRow;
      dto: CreateRegistrationDto;
      coupon: CouponRow | null;
      couponAmount: number;
      seatDiscounts: number[];
      waivers: WaiverRow[];
      tickets: ({
        category_id: string;
        price_inr: number;
        participant: { full_name: string; birth_date: string };
        division_id?: string | null;
        team_name?: string | null;
        team_size?: number | null;
      } | null)[];
      addons: AddonLine[];
      ip?: string;
      desk?: boolean;
    },
  ): Promise<RegistrationResult> {
    const free = result.total_inr === 0;
    try {
      if (result.repeat) {
        // A retried request: the booking exists. Only a free booking that was never confirmed (the first attempt died) is finished.
        if (free && result.status === 'pending_payment') {
          await confirmOrder(client, this.logger, result.order_id);
          return { ...result, status: 'paid', ticket_status: 'confirmed' };
        }
        return {
          ...result,
          ticket_status: result.status === 'paid' ? 'confirmed' : 'reserved',
        };
      }

      await this.saveEntryDetails(client, result, c.tickets);
      await this.saveAddons(client, result, c.addons);
      await this.saveIdProofs(client, c.ev.id, result, c.dto.seats);
      await this.signWaivers(client, result, c);

      if (c.coupon) {
        const red = await client.rpc('redeem_coupon', {
          p_coupon: c.coupon.id,
          p_order: result.order_id,
          p_user: null,
          p_email: c.dto.buyer.email.trim().toLowerCase(),
          p_amount: c.couponAmount,
        });
        if (red.error) {
          const m = red.error.message ?? '';
          if (/COUPON_/.test(m)) {
            await abandonOrder(client, this.logger, result.order_id);
            throw new ConflictException({
              code: 'COUPON_REFUSED',
              message: m.includes('PER_USER')
                ? 'You have already used that discount code the most times it allows'
                : m.includes('USED_UP')
                  ? 'That discount code has just been used up'
                  : 'That discount code can no longer be used',
            });
          }
          throw new Error(`redeem_coupon: ${m}`);
        }
      }

      // What each ticket got off (rule and code together), so ticket rows add up to the order.
      for (let i = 0; i < result.tickets.length; i++) {
        if (!c.seatDiscounts[i]) continue;
        const u = await client
          .from('tickets')
          .update({ discount_inr: c.seatDiscounts[i] })
          .eq('id', result.tickets[i].id);
        if (u.error) this.logger.error(`ticket discount -> ${u.error.message}`);
      }

      if (free) {
        await confirmOrder(client, this.logger, result.order_id);
        // Not awaited: a slow mail server never slows a booking, and the service swallows its own errors.
        void this.notify?.bookingConfirmed(result.order_id);
        return { ...result, status: 'paid', ticket_status: 'confirmed' };
      }
      // A desk entry is paid in person, so its place is held until the day ends in India, not for the online window.
      const ms = c.desk
        ? Math.max(
            60_000,
            Date.parse(`${istToday(new Date())}T23:59:59+05:30`) - Date.now(),
          )
        : holdMinutes() * 60_000;
      const minutes = Math.ceil(ms / 60_000);
      const until = new Date(Date.now() + ms).toISOString();
      const held = await client
        .from('tickets')
        .update({ reserved_until: until })
        .eq('order_id', result.order_id)
        .eq('status', 'reserved');
      if (held.error) throw new Error(`hold: ${held.error.message}`);
      return {
        ...result,
        ticket_status: 'reserved',
        hold_until: until,
        hold_minutes: minutes,
      };
    } catch (err) {
      if (err instanceof ConflictException) throw err;
      await abandonOrder(client, this.logger, result.order_id);
      this.logger.error(`finish registration failed: ${String(err)}`);
      throw new InternalServerErrorException(
        'Could not complete the registration',
      );
    }
  }

  /** Add-ons cannot be sold until their table exists (supabase/pending/20261231000001). */
  private async assertAddonsStored(client: SupabaseService['client']) {
    const { error } = await client.from('ticket_addons').select('id').limit(0);
    if (!error) return;
    if (isMissingTable(error))
      throw new UnprocessableEntityException('Add-ons are not switched on yet');
    this.fail('add-ons', error);
  }

  /** Every seat names a file that was really uploaded for this event. */
  private async assertIdProofs(
    client: SupabaseService['client'],
    eventId: string,
    seats: { id_proof?: string }[],
  ) {
    for (let i = 0; i < seats.length; i++) {
      const ref = seats[i].id_proof;
      const found = ref
        ? await client.storage
            .from(DOCUMENT_BUCKET)
            .createSignedUrl(`${eventId}/${ref}`, 60)
        : null;
      if (!found || found.error)
        throw new BadRequestException(
          `Participant ${i + 1}: upload an ID proof`,
        );
    }
  }

  private async saveIdProofs(
    client: SupabaseService['client'],
    eventId: string,
    result: RegistrationResult,
    seats: { id_proof?: string }[],
  ) {
    for (let i = 0; i < result.tickets.length; i++) {
      const ref = seats[i]?.id_proof;
      if (!ref) continue;
      const t = await client
        .from('tickets')
        .select('participant_id')
        .eq('id', result.tickets[i].id)
        .maybeSingle<{ participant_id: string }>();
      const saved = t.data
        ? await client
            .from('participants')
            .update({ id_proof_path: `${eventId}/${ref}` })
            .eq('id', t.data.participant_id)
        : null;
      // A missing column (SQL not applied) must not undo a booking.
      if (t.error || saved?.error)
        this.logger.warn(
          `id proof not linked -> ${(t.error ?? saved?.error)?.code ?? 'error'}`,
        );
    }
  }

  private async saveAddons(
    client: SupabaseService['client'],
    result: RegistrationResult,
    addons: AddonLine[],
  ) {
    if (addons.length === 0) return;
    const { error } = await client.from('ticket_addons').insert(
      addons.map((a) => ({
        order_id: result.order_id,
        ticket_id: result.tickets[a.seat].id,
        fee_item_id: a.fee_item_id,
        name_snapshot: a.name,
        amount_inr: a.amount_inr,
      })),
    );
    if (error) throw new Error(`add-ons: ${error.message}`);
  }

  /** The division and team of each ticket (the booking function does not take them). */
  private async saveEntryDetails(
    client: SupabaseService['client'],
    result: RegistrationResult,
    tickets:
      | {
          division_id?: string | null;
          team_name?: string | null;
          team_size?: number | null;
        }[]
      | (null | {
          division_id?: string | null;
          team_name?: string | null;
          team_size?: number | null;
        })[],
  ) {
    for (let i = 0; i < result.tickets.length; i++) {
      const t = tickets[i];
      if (!t || (!t.division_id && !t.team_name && !t.team_size)) continue;
      const res = await client
        .from('tickets')
        .update({
          ...(t.division_id ? { division_id: t.division_id } : {}),
          ...(t.team_name ? { team_name: t.team_name } : {}),
          ...(t.team_size ? { team_size: t.team_size } : {}),
        })
        .eq('id', result.tickets[i].id);
      if (res.error) throw new Error(`entry details: ${res.error.message}`);
    }
  }

  /** The event's divisions. No table (not applied) means none. */
  private async divisions(
    client: SupabaseService['client'],
    eventId: string,
  ): Promise<DivisionRow[]> {
    const { data, error } = await client
      .from('event_divisions')
      .select('id, name, gender, min_age, max_age')
      .eq('event_id', eventId)
      .order('sort_order');
    if (error) {
      if (isMissingTable(error)) {
        this.warnMissing('event_divisions');
        return [];
      }
      this.fail('divisions', error);
    }
    return data ?? [];
  }

  /** The questions of the pre-event survey when the organiser switched it on. */
  private async surveyQuestions(
    client: SupabaseService['client'],
    eventId: string,
  ): Promise<string[]> {
    const { data, error } = await client
      .from('event_surveys')
      .select('is_enabled, questions')
      .eq('event_id', eventId)
      .eq('phase', 'pre')
      .maybeSingle();
    if (error) {
      if (isMissingTable(error)) {
        this.warnMissing('event_surveys');
        return [];
      }
      this.fail('survey', error);
    }
    return surveyQuestions(data);
  }

  /** One signature per accepted waiver per ticket: the participant, or a guardian for a minor when the waiver has a guardian clause. */
  private async signWaivers(
    client: SupabaseService['client'],
    result: RegistrationResult,
    c: {
      ev: EventRow;
      dto: CreateRegistrationDto;
      waivers: WaiverRow[];
      tickets: ({
        participant: { full_name: string; birth_date: string };
      } | null)[];
      ip?: string;
    },
  ) {
    const accepted = new Set(
      (c.dto.accepted_waivers ?? []).map((a) => a.waiver_id),
    );
    const use = c.waivers.filter((w) => accepted.has(w.id));
    if (use.length === 0) return;
    const eventDay = c.ev.start_date ?? istToday();
    const ip = c.ip && isIP(c.ip) ? c.ip : null;
    const rows: Record<string, unknown>[] = [];
    result.tickets.forEach((t, i) => {
      const person = c.tickets[i]!.participant;
      const minor =
        isIsoDate(person.birth_date) &&
        ageOnDay(person.birth_date, {}, eventDay) < 18;
      for (const w of use) {
        const guardian =
          minor && w.has_minor_clause && Boolean(w.guardian_body);
        const signer = guardian ? c.dto.buyer.name.trim() : person.full_name;
        const text = mergeWaiverText(
          guardian ? (w.guardian_body as string) : w.body,
          {
            name: signer,
            event: c.ev.event_name,
            city: c.ev.city ?? '',
            date: c.ev.start_date ?? '',
          },
        );
        rows.push({
          waiver_id: w.id,
          waiver_version: w.version,
          event_id: c.ev.id,
          ticket_id: t.id,
          participant_id: t.participant_id,
          signed_as: guardian ? 'guardian' : 'participant',
          signer_name: signer,
          guardian_relation: guardian ? 'guardian' : null,
          method: 'checkout',
          body_sha256: sha256Hex(text),
          ip_address: ip,
        });
      }
    });
    const ins = await client.from('waiver_signatures').insert(rows);
    if (ins.error) throw new Error(`signatures: ${ins.error.message}`);
    // The legacy per-ticket stamp (0023) that a confirmed ticket must carry.
    const stamp = await client
      .from('tickets')
      .update({ waiver_accepted_at: new Date().toISOString() })
      .eq('order_id', result.order_id);
    if (stamp.error) throw new Error(`waiver stamp: ${stamp.error.message}`);
  }

  private async saleSettings(
    client: SupabaseService['client'],
    eventId: string,
  ): Promise<SaleSettings> {
    const { data, error } = await client
      .from('event_settings')
      .select('registration_open, restricted, application_based, allow_coupons')
      .eq('event_id', eventId)
      .maybeSingle<SaleSettings>();
    if (error) {
      if (isMissingTable(error)) {
        this.warnMissing('event_settings');
        return DEFAULT_SALE_SETTINGS;
      }
      this.fail('settings', error);
    }
    return { ...DEFAULT_SALE_SETTINGS, ...(data ?? {}) };
  }

  /** Ticket types with every sale column. is_active needs supabase/pending/20261216000001: until applied, every type counts as active. */
  private async categories(
    client: SupabaseService['client'],
    eventId: string,
  ): Promise<{
    data: SaleCat[] | null;
    error: { code?: string; message?: string } | null;
  }> {
    const run = (cols: string) =>
      client
        .from('event_categories')
        .select(cols)
        .eq('event_id', eventId) as unknown as PromiseLike<{
        data: SaleCat[] | null;
        error: { code?: string; message?: string } | null;
      }>;
    const first = await run(`${CATEGORY_COLUMNS}, is_active`);
    if (first.error && isMissingColumn(first.error)) {
      this.warnMissing('event_categories.is_active');
      return run(CATEGORY_COLUMNS);
    }
    return first;
  }

  /** The always-charged fees and opt-in add-ons the organiser set. No table (not applied) means no fees. */
  private async feeItems(
    client: SupabaseService['client'],
    eventId: string,
  ): Promise<FeeItem[]> {
    const { data, error } = await client
      .from('event_fee_items')
      .select('id, kind, name, amount_inr, is_active')
      .eq('event_id', eventId)
      .eq('is_active', true);
    if (error) {
      if (isMissingTable(error)) {
        this.warnMissing('event_fee_items');
        return [];
      }
      this.fail('fees', error);
    }
    return data ?? [];
  }

  /** The active waivers that cover this event (the organiser's, for all events or linked to this one). */
  private async waiversFor(
    client: SupabaseService['client'],
    ev: EventRow,
  ): Promise<WaiverRow[]> {
    if (!ev.organizer_id) return [];
    const [list, linked] = await Promise.all([
      client
        .from('waivers')
        .select(
          'id, name, body, guardian_body, has_minor_clause, is_required, applies_to_all_events, version',
        )
        .eq('organizer_id', ev.organizer_id)
        .eq('is_active', true),
      client.from('waiver_events').select('waiver_id').eq('event_id', ev.id),
    ]);
    for (const r of [list, linked]) {
      if (r.error) {
        if (isMissingTable(r.error)) {
          this.warnMissing('waivers');
          return [];
        }
        this.fail('waivers', r.error);
      }
    }
    const ids = new Set(
      ((linked.data ?? []) as { waiver_id: string }[]).map((r) => r.waiver_id),
    );
    return ((list.data ?? []) as unknown as WaiverRow[]).filter(
      (w) => w.applies_to_all_events || ids.has(w.id),
    );
  }

  /** The coupon a code means for this event, or null when no code was sent. Unknown and unusable codes answer alike. */
  private async coupon(
    client: SupabaseService['client'],
    eventId: string,
    code: string | undefined,
    settings: SaleSettings,
  ): Promise<CouponRow | null> {
    const typed = code?.trim();
    if (!typed) return null;
    if (!settings.allow_coupons)
      throw new ForbiddenException(
        'Discount codes are switched off for this event',
      );
    const resolved = await client.rpc('resolve_coupon', {
      p_event: eventId,
      p_code: typed,
    });
    if (resolved.error) {
      if (isMissingFunction(resolved.error)) {
        this.warnMissing('resolve_coupon');
        throw new UnprocessableEntityException(
          'Discount codes are not available right now',
        );
      }
      this.fail('resolve coupon', resolved.error);
    }
    if (!resolved.data)
      throw new UnprocessableEntityException('That discount code is not valid');
    const { data, error } = await client
      .from('coupons')
      .select(
        'id, code, discount_type, discount_value, min_order_inr, max_discount_inr, usage_limit, used_count, starts_at, ends_at, is_active, unlocks_category_id, coupon_categories(category_id)',
      )
      .eq('id', resolved.data as string)
      .maybeSingle();
    if (error) this.fail('coupon', error);
    if (!data)
      throw new UnprocessableEntityException('That discount code is not valid');
    const row = data as unknown as CouponRow & {
      coupon_categories?: { category_id: string }[] | null;
    };
    return {
      ...row,
      category_ids: (row.coupon_categories ?? []).map((x) => x.category_id),
    };
  }

  private async assertUnpaidCap(
    client: SupabaseService['client'],
    eventId: string,
    email: string,
    phone: string,
    newSeats: number,
  ) {
    const open = async (column: string, value: string) => {
      const { data, error } = await client
        .from('orders')
        .select('id, tickets(id, status)')
        .eq('event_context_id', eventId)
        .eq('status', 'pending_payment')
        .eq(column, value);
      if (error) this.fail('unpaid seats', error);
      return (data ?? []) as unknown as {
        id: string;
        tickets: { status: string }[] | null;
      }[];
    };
    const phone10 = phoneKey(phone);
    const [byEmail, byPhone] = await Promise.all([
      open('buyer_email', email),
      phone10.length === 10 ? open('buyer_phone_norm', phone10) : [],
    ]);
    const seen = new Map<string, number>();
    for (const o of [...byEmail, ...byPhone])
      seen.set(
        o.id,
        (o.tickets ?? []).filter((t) => t.status === 'reserved').length,
      );
    const held = [...seen.values()].reduce((n, x) => n + x, 0);
    // A contact with nothing held may always place one order (a team booking); after that the cap applies to what stays unpaid.
    if (held > 0 && held + newSeats > LIMITS.maxUnpaidSeatsPerContact)
      throw tooMany(
        `You already have ${held} unpaid ${held === 1 ? 'seat' : 'seats'} held for this event. Pay for them or wait for the hold to end before booking more`,
      );
  }

  private refuseIf(r: Refusal | null) {
    if (r) throw this.refusal(r);
  }

  private refusal(r: Refusal, categoryId?: string) {
    const body = {
      message: r.message,
      ...(r.code ? { code: r.code } : {}),
      ...(categoryId && r.code === 'SOLD_OUT'
        ? { category_id: categoryId }
        : {}),
    };
    if (r.status === 403) return new ForbiddenException(body);
    if (r.status === 409) return new ConflictException(body);
    return new UnprocessableEntityException(body);
  }

  private warnMissing(what: string) {
    if (this.warnedMissing.has(what)) return;
    this.warnedMissing.add(what);
    this.logger.warn(
      `registrations: ${what} is not in the database yet, sale rules that need it are skipped`,
    );
  }

  /** The event's own questions. show_if needs supabase/pending/20261216000004: until it is applied, retry without it (no rules then). */
  private async formFields(
    client: SupabaseService['client'],
    eventId: string,
  ): Promise<{
    data: FormFieldRow[] | null;
    error: { message?: string; code?: string } | null;
  }> {
    const run = (cols: string) =>
      client
        .from('event_form_fields')
        .select(cols)
        .eq('event_id', eventId)
        .order('sort_order') as unknown as PromiseLike<{
        data: FormFieldRow[] | null;
        error: { message?: string; code?: string } | null;
      }>;
    const base =
      'id, category_id, field_key, label, field_type, options, is_required';
    const first = await run(`${base}, show_if`);
    if (first.error && isMissingColumn(first.error)) return run(base);
    return first;
  }

  private fail(
    what: string,
    error: { message?: string; code?: string },
  ): never {
    this.logger.error(
      `registrations: ${what} failed: ${error.code ?? ''} ${error.message ?? ''}`,
    );
    throw new InternalServerErrorException(
      'Could not complete the registration',
    );
  }
}
