import { ageOn } from './registrations.logic';

/**
 * The organiser's switches, applied at sale. Pure functions: no database or HTTP, so every rule has a unit test
 * (sale-rules.spec.ts). Each returns null when the sale may go ahead, or a refusal the service turns into a 4xx.
 * Dates that carry no time (event days, "age as on") are compared as YYYY-MM-DD strings, never through new Date().
 */

export interface Refusal {
  /** HTTP class: 403 not allowed, 409 conflict (sold out), 422 closed or not yet open. */
  status: 403 | 409 | 422;
  message: string;
  code?: string;
}

/** The event_settings columns that decide who may register. A missing row means the column defaults (everything open). */
export interface SaleSettings {
  registration_open: boolean;
  restricted: boolean;
  application_based: boolean;
  allow_coupons: boolean;
}

export const DEFAULT_SALE_SETTINGS: SaleSettings = {
  registration_open: true,
  restricted: false,
  application_based: false,
  allow_coupons: true,
};

export function settingsRefusal(s: SaleSettings): Refusal | null {
  if (!s.registration_open)
    return {
      status: 422,
      message: 'The organiser has closed registration for this event',
    };
  if (s.restricted)
    return {
      status: 403,
      message:
        'This event is by invitation only. Ask the organiser for an invitation',
    };
  if (s.application_based)
    return {
      status: 403,
      message:
        'This event needs the organiser to approve you before you can register. Apply on the event page',
    };
  return null;
}

/** The event row, as far as the sale rules care. */
export interface SaleEvent {
  status: string;
  start_date: string | null;
  end_date: string | null;
}

/** Closed when the event is over (its last day, else its start day, is before today) or its status says so. */
export function eventRefusal(ev: SaleEvent, today: string): Refusal | null {
  if (['completed', 'cancelled'].includes(ev.status))
    return { status: 422, message: 'Registration for this event is closed' };
  const last = ev.end_date ?? ev.start_date;
  if (last && last < today)
    return {
      status: 422,
      message: 'This event has already taken place, so registration is closed',
    };
  return null;
}

/** A ticket type, with every column that decides whether it can be sold. */
export interface SaleCategory {
  id: string;
  label: string;
  capacity: number | null;
  slots_taken: number | null;
  is_active?: boolean | null;
  is_hidden?: boolean | null;
  is_sold_out?: boolean | null;
  sales_start_at?: string | null;
  sales_end_at?: string | null;
  max_per_order?: number | null;
  age_as_on_date?: string | null;
}

/**
 * Can `seats` seats of this ticket type be sold at `now`? `unlocked` is true when the buyer's code unlocks a hidden type.
 * A hidden type looks like it does not exist to everyone else.
 */
export function categoryRefusal(
  cat: SaleCategory,
  seats: number,
  now: Date,
  unlocked: boolean,
): Refusal | null {
  if (cat.is_hidden && !unlocked)
    return {
      status: 403,
      message: `${cat.label} is only sold with an access code from the organiser`,
    };
  if (cat.is_active === false)
    return {
      status: 422,
      message: `${cat.label} is not on sale at the moment`,
    };
  if (cat.sales_start_at && new Date(cat.sales_start_at) > now)
    return {
      status: 422,
      message: `Sales for ${cat.label} have not opened yet`,
    };
  if (cat.sales_end_at && new Date(cat.sales_end_at) < now)
    return { status: 422, message: `Sales for ${cat.label} have ended` };
  const left =
    cat.capacity === null ? null : cat.capacity - (cat.slots_taken ?? 0);
  if (cat.is_sold_out === true || (left !== null && left < 1))
    return {
      status: 409,
      code: 'SOLD_OUT',
      message: `${cat.label} has sold out`,
    };
  if (left !== null && seats > left)
    return {
      status: 409,
      code: 'SOLD_OUT',
      message: `Only ${left} ${left === 1 ? 'place is' : 'places are'} left in ${cat.label}`,
    };
  if (cat.max_per_order && seats > cat.max_per_order)
    return {
      status: 422,
      message: `At most ${cat.max_per_order} ${cat.max_per_order === 1 ? 'ticket' : 'tickets'} of ${cat.label} per order`,
    };
  return null;
}

/** The day a ticket type measures age on: its own fixed date when the organiser set one, else the event's first day. */
export function ageDay(
  cat: Pick<SaleCategory, 'age_as_on_date'>,
  eventDay: string,
): string {
  return cat.age_as_on_date || eventDay;
}

export function ageOnDay(
  birthDate: string,
  cat: Pick<SaleCategory, 'age_as_on_date'>,
  eventDay: string,
): number {
  return ageOn(birthDate, ageDay(cat, eventDay));
}

/* ------------------------------------------------------------------ */
/* Money                                                               */
/* ------------------------------------------------------------------ */

export interface FeeItem {
  id?: string;
  kind: string;
  name: string;
  amount_inr: number;
  is_active: boolean;
}

export interface CouponRow {
  id: string;
  code: string;
  discount_type: string;
  discount_value: number;
  min_order_inr: number;
  max_discount_inr: number | null;
  usage_limit: number | null;
  used_count: number;
  starts_at: string | null;
  ends_at: string | null;
  is_active: boolean;
  unlocks_category_id: string | null;
  /** Ticket types the coupon is limited to; empty = every ticket type. */
  category_ids: string[];
}

/** Why a code cannot be used, in words a buyer understands (null = it can). Same words for unknown and unusable codes on purpose. */
export function couponRefusal(
  c: CouponRow | null,
  subtotal: number,
  now: Date,
): Refusal | null {
  const bad = (message: string): Refusal => ({ status: 422, message });
  if (!c || !c.is_active) return bad('That discount code is not valid');
  if (c.starts_at && new Date(c.starts_at) > now)
    return bad('That discount code is not valid yet');
  if (c.ends_at && new Date(c.ends_at) < now)
    return bad('That discount code has expired');
  if (c.usage_limit !== null && c.used_count >= c.usage_limit)
    return bad('That discount code has been used up');
  if (subtotal < c.min_order_inr)
    return bad(`That code needs an order of at least Rs ${c.min_order_inr}`);
  return null;
}

/** The discount in rupees on the part of the order the coupon covers (percent or flat, capped, never above the covered amount). */
export function couponDiscount(
  c: CouponRow,
  seatPrices: { category_id: string; price: number }[],
): number {
  const covered = seatPrices
    .filter(
      (s) =>
        c.category_ids.length === 0 || c.category_ids.includes(s.category_id),
    )
    .reduce((n, s) => n + s.price, 0);
  let off =
    c.discount_type === 'percent'
      ? Math.round((covered * c.discount_value) / 100)
      : c.discount_value;
  if (c.max_discount_inr !== null) off = Math.min(off, c.max_discount_inr);
  return Math.max(0, Math.min(off, covered));
}

/** GST charged on the platform fee (not on the ticket). */
export const FEE_GST_PCT = 18;

/**
 * The platform fee rate the buyer pays on this event, in percent. 0 when the organiser absorbs the fee, or when no rate
 * has been set: the event's own `platform_fee_pct`, else PLATFORM_FEE_PCT. No rate is assumed.
 */
export function buyerFeePct(
  ev: {
    fee_paid_by?: string | null;
    platform_fee_pct?: number | string | null;
  },
  env: NodeJS.ProcessEnv = process.env,
): number {
  if (ev.fee_paid_by === 'organizer') return 0;
  const raw = ev.platform_fee_pct ?? env.PLATFORM_FEE_PCT;
  const n = Number(raw);
  return raw !== '' && Number.isFinite(n) && n > 0 && n <= 100 ? n : 0;
}

/** The fee on a ticket amount, with GST on the fee. The checkout page works it out the same way (lib/checkout.ts). */
export function platformFee(base: number, pct: number): number {
  const fee = Math.round((Math.max(0, base) * pct) / 100);
  return fee + Math.round((fee * FEE_GST_PCT) / 100);
}

/**
 * The order's money, computed on the server only. With no custom fees and no coupon this is exactly the old rule
 * (tax = rate on the subtotal when prices are tax-exclusive), so events without fees keep identical totals.
 * Order: subtotal, minus the coupon, GST on what is left, plus the organiser's always-charged custom fees (one of each per
 * order, not taxed). `addonsInr` is the sum of the add-ons the buyer picked: part of the subtotal, taxed like a ticket,
 * never discounted by a code.
 */
export function orderMoney(
  prices: number[],
  taxMode: string | null,
  gstRate: number | null,
  discount: number,
  fees: FeeItem[],
  feePct = 0,
  addonsInr = 0,
) {
  const tickets = prices.reduce((n, p) => n + p, 0);
  const subtotal = tickets + addonsInr;
  const off = Math.min(Math.max(discount, 0), tickets);
  const tax =
    taxMode === 'exclusive' && gstRate
      ? Math.round(((subtotal - off) * gstRate) / 100)
      : 0;
  const fee =
    fees
      .filter((f) => f.kind === 'custom_fee' && f.is_active)
      .reduce((n, f) => n + f.amount_inr, 0) +
    platformFee(subtotal - off, feePct);
  return {
    subtotal_inr: subtotal,
    tax_inr: tax,
    fee_inr: fee,
    discount_inr: off,
    total_inr: subtotal - off + tax + fee,
  };
}

/** Splits an order discount over its seats (largest remainder goes to the first seats), so ticket rows add up to the order. */
export function splitDiscount(prices: number[], discount: number): number[] {
  const sum = prices.reduce((n, p) => n + p, 0);
  if (discount <= 0 || sum <= 0) return prices.map(() => 0);
  const parts = prices.map((p) => Math.floor((discount * p) / sum));
  let rest = discount - parts.reduce((n, p) => n + p, 0);
  for (let i = 0; rest > 0 && i < parts.length; i++) {
    if (parts[i] < prices[i]) {
      parts[i] += 1;
      rest -= 1;
    }
  }
  return parts;
}

/* ------------------------------------------------------------------ */
/* Waivers                                                             */
/* ------------------------------------------------------------------ */

export interface WaiverRef {
  id: string;
  name: string;
  version: number;
  is_required: boolean;
}

export interface WaiverAcceptance {
  waiver_id: string;
  version?: number;
}

/** Every required waiver must be accepted, at its current version. */
export function waiverRefusal(
  waivers: WaiverRef[],
  accepted: WaiverAcceptance[] | undefined,
): Refusal | null {
  const got = new Map((accepted ?? []).map((a) => [a.waiver_id, a.version]));
  for (const w of waivers) {
    if (!w.is_required) continue;
    if (!got.has(w.id))
      return {
        status: 403,
        message: `Accept the waiver "${w.name}" to book`,
        code: 'WAIVER_REQUIRED',
      };
    const v = got.get(w.id);
    if (v !== undefined && v !== w.version)
      return {
        status: 409,
        message: `The waiver "${w.name}" has changed. Read it again and accept it to book`,
        code: 'WAIVER_CHANGED',
      };
  }
  return null;
}
