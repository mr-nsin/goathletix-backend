import {
  average,
  changedReviewFields,
  dailySeries,
  isLowStock,
  missingForSubmit,
  shipTo,
  slugify,
  statusAfterEdit,
  stockStatusFrom,
} from './seller.logic';

describe('slugify', () => {
  it('makes a url-safe slug', () => {
    expect(slugify('  Trail Shoes — Pro (Men) ')).toBe('trail-shoes-pro-men');
    expect(slugify('Café Électrolyte')).toBe('cafe-electrolyte');
  });
  it('never returns an empty slug', () => {
    expect(slugify('!!!')).toBe('product');
  });
});

describe('moderation on edit', () => {
  const current = {
    title: 'Shoe',
    price_inr: 1000,
    mrp_inr: 1200,
    image_urls: ['https://a/x.jpg'],
  };
  it('ignores equal values', () => {
    expect(
      changedReviewFields(current, { title: 'Shoe', price_inr: 1000 }),
    ).toEqual([]);
  });
  it('flags title, price and images', () => {
    expect(
      changedReviewFields(current, {
        title: 'New',
        price_inr: 900,
        image_urls: ['https://a/y.jpg'],
      }),
    ).toEqual(['title', 'image_urls', 'price_inr']);
  });
  it('sends an approved product back to review on a shopper-visible change', () => {
    expect(statusAfterEdit('approved', ['price_inr'])).toBe('pending_review');
  });
  it('keeps an approved product approved when nothing visible changed', () => {
    expect(statusAfterEdit('approved', [])).toBe('approved');
  });
  it('never moves a product to approved', () => {
    for (const s of [
      'draft',
      'pending_review',
      'rejected',
      'changes_requested',
    ])
      expect(statusAfterEdit(s, ['title'])).not.toBe('approved');
  });
  it('treats an unknown status as a draft', () => {
    expect(statusAfterEdit('live', ['title'])).toBe('draft');
  });
});

describe('missingForSubmit', () => {
  const ready = {
    title: 'Trail shoe',
    description: 'A light shoe for long trail runs.',
    category: 'shoes',
    price_inr: 4999,
    image_urls: ['https://a/x.jpg'],
    purchase_mode: 'external_link',
    external_url: 'https://shop.example/p',
  };
  it('is empty for a complete product', () => {
    expect(missingForSubmit(ready, 0)).toEqual([]);
  });
  it('lists plain-language gaps', () => {
    const m = missingForSubmit(
      { title: 'x', purchase_mode: 'external_link' },
      0,
    );
    expect(m).toEqual(
      expect.arrayContaining([
        'A product name',
        'A description of at least 20 characters',
        'A category',
        'A price above zero',
        'At least one photo',
        'The link to your own product page',
      ]),
    );
  });
  it('wants a variant for checkout products', () => {
    const p = { ...ready, purchase_mode: 'checkout', external_url: null };
    expect(missingForSubmit(p, 0)).toEqual([
      'At least one size or colour with stock',
    ]);
    expect(missingForSubmit(p, 1)).toEqual([]);
  });
});

describe('stock', () => {
  const v = (stock: number, reserved = 0, low = 5, active = true) => ({
    stock_qty: stock,
    reserved_qty: reserved,
    low_stock_threshold: low,
    is_active: active,
  });
  it('has no opinion without variants', () => {
    expect(stockStatusFrom([])).toBeNull();
    expect(stockStatusFrom([v(10, 0, 5, false)])).toBeNull();
  });
  it('is out of stock when nothing is available', () => {
    expect(stockStatusFrom([v(3, 3), v(0)])).toBe('out_of_stock');
  });
  it('is low when any variant is at or under its limit', () => {
    expect(stockStatusFrom([v(50), v(5)])).toBe('low');
  });
  it('is in stock otherwise', () => {
    expect(stockStatusFrom([v(50), v(20)])).toBe('in_stock');
  });
  it('isLowStock ignores inactive variants and counts reserved stock', () => {
    expect(isLowStock(v(8, 4))).toBe(true);
    expect(isLowStock(v(2, 0, 5, false))).toBe(false);
  });
});

describe('dailySeries', () => {
  it('fills every day with zeros and sums matching days', () => {
    const now = new Date('2026-12-25T10:00:00Z');
    const s = dailySeries(
      [
        { created_at: '2026-12-25T01:00:00Z', total_inr: 500 },
        { created_at: '2026-12-25T09:00:00Z', total_inr: 250 },
        { created_at: '2026-12-23T09:00:00Z', total_inr: 100 },
        { created_at: '2026-10-01T09:00:00Z', total_inr: 999 },
      ],
      3,
      now,
    );
    expect(s).toEqual([
      { day: '2026-12-23', orders: 1, revenue_inr: 100 },
      { day: '2026-12-24', orders: 0, revenue_inr: 0 },
      { day: '2026-12-25', orders: 2, revenue_inr: 750 },
    ]);
  });
});

describe('small helpers', () => {
  it('averages to one decimal, null when empty', () => {
    expect(average([])).toBeNull();
    expect(average([5, 4, 4])).toBe(4.3);
  });
  it('shipTo returns city and state only', () => {
    expect(
      shipTo({ city: 'Pune', state: 'MH', line1: 'secret', phone: '1' }),
    ).toEqual({
      city: 'Pune',
      state: 'MH',
    });
    expect(shipTo(null)).toEqual({ city: null, state: null });
  });
});
