import {
  bestRule,
  combineDiscounts,
  memberCodeKnown,
  type DiscountRule,
} from './discounts.logic';

const rule = (over: Partial<DiscountRule> = {}): DiscountRule => ({
  id: 'r',
  kind: 'group',
  name: 'Group of 3',
  min_seats: 3,
  discount_type: 'percent',
  discount_value: 10,
  member_code: null,
  member_emails: [],
  stacks_with_coupon: false,
  is_active: true,
  ...over,
});
const seats = (n: number, email?: string) =>
  Array.from({ length: n }, () => ({ price: 500, email }));

describe('group and member discounts', () => {
  it('needs the minimum number of tickets', () => {
    expect(bestRule([rule()], seats(2), null)).toBeNull();
    expect(bestRule([rule()], seats(3), null)?.total).toBe(150);
  });

  it('matches a member code on every ticket, a member email on that ticket only', () => {
    const m = rule({
      kind: 'member',
      min_seats: 1,
      discount_type: 'flat',
      discount_value: 100,
      member_code: 'CLUB',
      member_emails: ['a@x.in'],
    });
    expect(bestRule([m], seats(2), ' club ')?.total).toBe(200);
    expect(
      bestRule([m], [...seats(1, 'A@x.in'), ...seats(1, 'b@x.in')], '')
        ?.perSeat,
    ).toEqual([100, 0]);
    expect(memberCodeKnown([m], 'club')).toBe(true);
    expect(memberCodeKnown([m], 'nope')).toBe(false);
  });

  it('takes the single best rule and never goes below zero', () => {
    const flat = rule({
      id: 'f',
      min_seats: 2,
      discount_type: 'flat',
      discount_value: 9999,
    });
    expect(bestRule([rule(), flat], seats(3), null)?.total).toBe(1500);
  });

  it('keeps the larger of rule and coupon when they do not stack', () => {
    const auto = bestRule([rule()], seats(3), null);
    const half = (p: number[]) => p.reduce((a, b) => a + b, 0) / 2;
    const small = () => 50;
    expect(combineDiscounts([500, 500, 500], auto, half)).toMatchObject({
      couponAmount: 750,
      ruleAmount: 0,
      label: null,
    });
    expect(combineDiscounts([500, 500, 500], auto, small)).toMatchObject({
      couponAmount: 0,
      ruleAmount: 150,
      label: 'Group of 3',
    });
  });

  it('applies a stacking rule first, then the coupon on what is left', () => {
    const auto = bestRule([rule({ stacks_with_coupon: true })], seats(3), null);
    const out = combineDiscounts([500, 500, 500], auto, (p) =>
      Math.round(p.reduce((a, b) => a + b, 0) / 10),
    );
    expect(out.couponAmount).toBe(135);
    expect(out.perSeat.reduce((a, b) => a + b, 0)).toBe(285);
  });
});
