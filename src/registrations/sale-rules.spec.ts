import {
  categoryRefusal,
  couponDiscount,
  couponRefusal,
  buyerFeePct,
  eventRefusal,
  platformFee,
  orderMoney,
  settingsRefusal,
  splitDiscount,
  waiverRefusal,
  ageDay,
  type CouponRow,
  type SaleCategory,
} from './sale-rules';

const cat = (over: Partial<SaleCategory> = {}): SaleCategory => ({
  id: 'c1',
  label: '10K',
  capacity: 10,
  slots_taken: 2,
  ...over,
});
const NOW = new Date('2027-01-10T06:00:00Z');
const coupon = (over: Partial<CouponRow> = {}): CouponRow => ({
  id: 'k1',
  code: 'SAVE',
  discount_type: 'percent',
  discount_value: 10,
  min_order_inr: 0,
  max_discount_inr: null,
  usage_limit: null,
  used_count: 0,
  starts_at: null,
  ends_at: null,
  is_active: true,
  unlocks_category_id: null,
  category_ids: [],
  ...over,
});

describe('settingsRefusal', () => {
  const open = {
    registration_open: true,
    restricted: false,
    application_based: false,
    allow_coupons: true,
  };
  it('lets an open event through', () =>
    expect(settingsRefusal(open)).toBeNull());
  it('refuses when registration is closed', () =>
    expect(settingsRefusal({ ...open, registration_open: false })?.status).toBe(
      422,
    ));
  it('refuses restricted and application-based events with a 403', () => {
    expect(settingsRefusal({ ...open, restricted: true })?.status).toBe(403);
    expect(settingsRefusal({ ...open, application_based: true })?.status).toBe(
      403,
    );
  });
});

describe('eventRefusal', () => {
  it('closes an event whose last day has passed, by calendar string', () => {
    const ev = { status: 'upcoming', start_date: '2027-01-09', end_date: null };
    expect(eventRefusal(ev, '2027-01-10')?.status).toBe(422);
    expect(
      eventRefusal({ ...ev, end_date: '2027-01-10' }, '2027-01-10'),
    ).toBeNull();
  });
  it('closes cancelled and completed events', () => {
    expect(
      eventRefusal(
        { status: 'cancelled', start_date: null, end_date: null },
        '2027-01-10',
      ),
    ).not.toBeNull();
  });
});

describe('categoryRefusal', () => {
  it('sells an ordinary type', () =>
    expect(categoryRefusal(cat(), 2, NOW, false)).toBeNull());
  it('refuses a switched-off type', () =>
    expect(
      categoryRefusal(cat({ is_active: false }), 1, NOW, false)?.status,
    ).toBe(422));
  it('hides a hidden type unless a code unlocks it', () => {
    expect(
      categoryRefusal(cat({ is_hidden: true }), 1, NOW, false)?.status,
    ).toBe(403);
    expect(categoryRefusal(cat({ is_hidden: true }), 1, NOW, true)).toBeNull();
  });
  it('refuses a sold out type, flag or capacity, with the SOLD_OUT code', () => {
    expect(
      categoryRefusal(cat({ is_sold_out: true }), 1, NOW, false)?.code,
    ).toBe('SOLD_OUT');
    expect(
      categoryRefusal(cat({ slots_taken: 10 }), 1, NOW, false)?.status,
    ).toBe(409);
    expect(categoryRefusal(cat(), 9, NOW, false)?.message).toMatch(
      /Only 8 places/,
    );
  });
  it('respects the sales window', () => {
    expect(
      categoryRefusal(
        cat({ sales_start_at: '2027-02-01T00:00:00Z' }),
        1,
        NOW,
        false,
      )?.message,
    ).toMatch(/not opened/);
    expect(
      categoryRefusal(
        cat({ sales_end_at: '2027-01-01T00:00:00Z' }),
        1,
        NOW,
        false,
      )?.message,
    ).toMatch(/ended/);
  });
  it('enforces max per order', () =>
    expect(
      categoryRefusal(cat({ max_per_order: 2 }), 3, NOW, false)?.message,
    ).toMatch(/At most 2/));
});

describe('ageDay', () => {
  it('uses the fixed date, else the event day', () => {
    expect(ageDay({ age_as_on_date: '2027-01-01' }, '2027-03-01')).toBe(
      '2027-01-01',
    );
    expect(ageDay({ age_as_on_date: null }, '2027-03-01')).toBe('2027-03-01');
  });
});

describe('money', () => {
  it('keeps the old totals when there are no fees and no coupon', () => {
    expect(orderMoney([500, 500], 'exclusive', 18, 0, [])).toEqual({
      subtotal_inr: 1000,
      tax_inr: 180,
      fee_inr: 0,
      discount_inr: 0,
      total_inr: 1180,
    });
    expect(orderMoney([500], 'inclusive', 18, 0, []).total_inr).toBe(500);
  });
  it('takes the coupon off before tax and adds only active custom fees', () => {
    const m = orderMoney([1000], 'exclusive', 18, 100, [
      { kind: 'custom_fee', name: 'Late', amount_inr: 50, is_active: true },
      { kind: 'custom_fee', name: 'Off', amount_inr: 70, is_active: false },
      { kind: 'addon', name: 'Tee', amount_inr: 300, is_active: true },
    ]);
    expect(m).toEqual({
      subtotal_inr: 1000,
      tax_inr: 162,
      fee_inr: 50,
      discount_inr: 100,
      total_inr: 1112,
    });
  });
  it('never discounts below zero', () =>
    expect(orderMoney([100], null, null, 500, []).total_inr).toBe(0));
  it('splits a discount over seats so it adds up', () => {
    const parts = splitDiscount([300, 300, 400], 100);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(100);
  });
});

describe('coupons', () => {
  it('refuses unknown, off, early, expired, used-up and too-small orders', () => {
    expect(couponRefusal(null, 100, NOW)?.status).toBe(422);
    expect(
      couponRefusal(coupon({ is_active: false }), 100, NOW),
    ).not.toBeNull();
    expect(
      couponRefusal(coupon({ starts_at: '2027-02-01T00:00:00Z' }), 100, NOW),
    ).not.toBeNull();
    expect(
      couponRefusal(coupon({ ends_at: '2027-01-01T00:00:00Z' }), 100, NOW),
    ).not.toBeNull();
    expect(
      couponRefusal(coupon({ usage_limit: 5, used_count: 5 }), 100, NOW),
    ).not.toBeNull();
    expect(
      couponRefusal(coupon({ min_order_inr: 500 }), 100, NOW),
    ).not.toBeNull();
    expect(couponRefusal(coupon(), 100, NOW)).toBeNull();
  });
  it('computes percent and flat discounts on the covered tickets only, with a cap', () => {
    const seats = [
      { category_id: 'a', price: 1000 },
      { category_id: 'b', price: 500 },
    ];
    expect(couponDiscount(coupon(), seats)).toBe(150);
    expect(couponDiscount(coupon({ category_ids: ['b'] }), seats)).toBe(50);
    expect(
      couponDiscount(
        coupon({ discount_type: 'flat', discount_value: 5000 }),
        seats,
      ),
    ).toBe(1500);
    expect(couponDiscount(coupon({ max_discount_inr: 40 }), seats)).toBe(40);
  });
});

describe('waiverRefusal', () => {
  const w = [{ id: 'w1', name: 'Release', version: 2, is_required: true }];
  it('needs every required waiver', () => {
    expect(waiverRefusal(w, [])?.status).toBe(403);
    expect(waiverRefusal(w, [{ waiver_id: 'w1' }])).toBeNull();
  });
  it('refuses text that changed since it was read', () =>
    expect(waiverRefusal(w, [{ waiver_id: 'w1', version: 1 }])?.status).toBe(
      409,
    ));
  it('does not need an optional waiver', () =>
    expect(waiverRefusal([{ ...w[0], is_required: false }], [])).toBeNull());
});

describe('platform fee', () => {
  it('is charged to the buyer only when a rate is set and the organiser does not absorb it', () => {
    expect(buyerFeePct({ fee_paid_by: 'buyer' }, {})).toBe(0);
    expect(buyerFeePct({}, { PLATFORM_FEE_PCT: '' })).toBe(0);
    expect(buyerFeePct({}, { PLATFORM_FEE_PCT: 'abc' })).toBe(0);
    expect(buyerFeePct({}, { PLATFORM_FEE_PCT: '5' })).toBe(5);
    expect(
      buyerFeePct({ platform_fee_pct: '2.5' }, { PLATFORM_FEE_PCT: '5' }),
    ).toBe(2.5);
    expect(
      buyerFeePct({ platform_fee_pct: 0 }, { PLATFORM_FEE_PCT: '5' }),
    ).toBe(0);
    expect(
      buyerFeePct({ fee_paid_by: 'organizer' }, { PLATFORM_FEE_PCT: '5' }),
    ).toBe(0);
  });

  it('adds GST on the fee, after the discount, and nothing on a free order', () => {
    expect(platformFee(1000, 5)).toBe(59);
    expect(platformFee(0, 5)).toBe(0);
    expect(orderMoney([1000], null, null, 200, [], 5)).toMatchObject({
      fee_inr: 47,
      total_inr: 847,
    });
    expect(orderMoney([1000], null, null, 0, []).total_inr).toBe(1000);
  });
});
