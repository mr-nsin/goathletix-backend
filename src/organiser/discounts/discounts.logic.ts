import { splitDiscount } from '../../registrations/sale-rules';

/**
 * Group and member discounts. Pure functions; the server is the only place a price is decided.
 *
 *  - group: at least `min_seats` tickets in one order; every ticket is discounted.
 *  - member: the buyer gives the member code (every ticket), or a participant's email is on the member
 *    list (that ticket only).
 *  - At most ONE rule applies: the one that takes off the most (first one on a tie).
 *  - With a coupon: a rule marked `stacks_with_coupon` is taken off first and the coupon works on what is
 *    left. Otherwise the larger of the two is used, never both; the buyer keeps the better price.
 *  - `percent` is of each eligible ticket; `flat` is rupees off each eligible ticket. Never below zero.
 */
export interface DiscountRule {
  id: string;
  kind: 'group' | 'member';
  name: string;
  min_seats: number;
  discount_type: 'percent' | 'flat';
  discount_value: number;
  member_code: string | null;
  member_emails: string[] | null;
  stacks_with_coupon: boolean;
  is_active: boolean;
}

export interface DiscountSeat {
  price: number;
  email?: string | null;
}

export interface RuleDiscount {
  rule: DiscountRule;
  total: number;
  /** Rupees off each seat, in seat order. */
  perSeat: number[];
}

export const normaliseCode = (c: string | null | undefined) =>
  (c ?? '').trim().toUpperCase();

export const hasMemberCodeRule = (rules: DiscountRule[]) =>
  rules.some((r) => r.is_active && r.kind === 'member' && !!r.member_code);

export const memberCodeKnown = (rules: DiscountRule[], code: string) =>
  rules.some(
    (r) =>
      r.is_active &&
      r.kind === 'member' &&
      !!r.member_code &&
      normaliseCode(r.member_code) === normaliseCode(code),
  );

function ruleSeats(
  rule: DiscountRule,
  seats: DiscountSeat[],
  memberCode: string,
): boolean[] {
  if (seats.length < rule.min_seats) return seats.map(() => false);
  if (rule.kind === 'group') return seats.map(() => true);
  if (
    rule.member_code &&
    memberCode &&
    normaliseCode(rule.member_code) === memberCode
  )
    return seats.map(() => true);
  const list = new Set(
    (rule.member_emails ?? []).map((e) => e.trim().toLowerCase()),
  );
  return seats.map((s) => !!s.email && list.has(s.email.trim().toLowerCase()));
}

export function bestRule(
  rules: DiscountRule[],
  seats: DiscountSeat[],
  memberCode: string | null | undefined,
): RuleDiscount | null {
  const code = normaliseCode(memberCode);
  let best: RuleDiscount | null = null;
  for (const rule of rules) {
    if (!rule.is_active) continue;
    const eligible = ruleSeats(rule, seats, code);
    const perSeat = seats.map((s, i) => {
      if (!eligible[i] || s.price <= 0) return 0;
      const off =
        rule.discount_type === 'percent'
          ? Math.round((s.price * rule.discount_value) / 100)
          : rule.discount_value;
      return Math.max(0, Math.min(off, s.price));
    });
    const total = perSeat.reduce((n, x) => n + x, 0);
    if (total > 0 && (!best || total > best.total))
      best = { rule, total, perSeat };
  }
  return best;
}

/**
 * Combines the automatic rule with a coupon. `coupon(prices)` returns the coupon discount for the given
 * seat prices. Returns the per-seat rupees off, how much of it the coupon gave, and the line label.
 */
export function combineDiscounts(
  prices: number[],
  auto: RuleDiscount | null,
  coupon: ((prices: number[]) => number) | null,
) {
  const none = prices.map(() => 0);
  const couponOff = coupon ? Math.max(0, coupon(prices)) : 0;
  const couponSplit = () => splitDiscount(prices, couponOff);
  if (!auto)
    return {
      perSeat: couponOff ? couponSplit() : none,
      couponAmount: couponOff,
      ruleAmount: 0,
      label: null as string | null,
    };
  if (auto.rule.stacks_with_coupon && coupon) {
    const left = prices.map((p, i) => p - auto.perSeat[i]);
    const extra = Math.max(0, coupon(left));
    const split = splitDiscount(left, extra);
    return {
      perSeat: auto.perSeat.map((x, i) => x + split[i]),
      couponAmount: extra,
      ruleAmount: auto.total,
      label: auto.rule.name,
    };
  }
  if (couponOff > auto.total)
    return {
      perSeat: couponSplit(),
      couponAmount: couponOff,
      ruleAmount: 0,
      label: null,
    };
  return {
    perSeat: auto.perSeat,
    couponAmount: 0,
    ruleAmount: auto.total,
    label: auto.rule.name,
  };
}
