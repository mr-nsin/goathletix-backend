import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HttpException } from '@nestjs/common';
import { SellerOrdersService } from './seller-orders.service';
import { fakeSupabase } from './seller.testkit';
import { StockReservationService } from './stock-reservation.service';

const USER = '22222222-2222-4222-8222-222222222222';
const VARIANT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ORDER = {
  key: 'checkout-0001',
  items: [{ variant_id: VARIANT, quantity: 2 }],
  address: { city: 'Pune' },
};

const status = async (p: Promise<unknown>) => {
  const e: unknown = await p.then(
    () => null,
    (x: unknown) => x,
  );
  return (e as HttpException).getStatus();
};

function stock(answers: Record<string, { data?: unknown; error?: unknown }>) {
  const w = fakeSupabase(() => []);
  const calls: string[] = [];
  w.supabase.client.rpc = ((fn: string) => {
    calls.push(fn);
    return Promise.resolve({ data: null, error: null, ...answers[fn] });
  }) as never;
  return { ...w, calls, service: new StockReservationService(w.supabase) };
}

const placed = {
  result: 'placed',
  order_id: 'o1',
  order_number: 'GA-1',
  status: 'pending_payment',
  total_inr: 1000,
  hold_until: '2027-01-10T00:00:00Z',
};

describe('holding stock for a gear order', () => {
  it('releases expired holds, then places the order in one database call', async () => {
    const e = stock({ place_gear_order: { data: placed } });
    const out = await e.service.place(USER, ORDER);
    expect(e.calls).toEqual(['release_expired_gear_holds', 'place_gear_order']);
    expect(out).toMatchObject({ order_id: 'o1', total_inr: 1000 });
    // No read-then-write of quantities from the API.
    expect(e.queries).toEqual([]);
  });

  it('gives a repeat the first order', async () => {
    const e = stock({
      place_gear_order: { data: { ...placed, result: 'exists' } },
    });
    expect(await e.service.place(USER, ORDER)).toMatchObject({
      order_id: 'o1',
    });
  });

  it.each([
    ['insufficient_stock', 409],
    ['unavailable', 409],
    ['invalid', 400],
  ])('answers %s with %i', async (result, code) => {
    const e = stock({ place_gear_order: { data: { result } } });
    expect(await status(e.service.place(USER, ORDER))).toBe(code);
  });

  it('answers 503 until the SQL is applied, and the sweep stays quiet', async () => {
    const missing = { error: { code: 'PGRST202' } };
    const e = stock({
      place_gear_order: missing,
      confirm_gear_order: missing,
      release_expired_gear_holds: missing,
    });
    expect(await status(e.service.place(USER, ORDER))).toBe(503);
    expect(await status(e.service.confirm('o1'))).toBe(503);
    await expect(e.service.releaseExpired()).resolves.toBe(0);
  });
});

describe('moving an order whose stock is held', () => {
  it.each([
    ['GA001', 'not paid'],
    ['GA002', 'cancelled'],
  ])('turns %s into a 409', async (code, word) => {
    const w = fakeSupabase((q) => {
      if (q.ops.some(([n]) => n === 'update'))
        return { data: null, error: { code } };
      return { data: { id: 'o1', status: 'pending' }, error: null };
    });
    const orders = new SellerOrdersService(w.supabase);
    await expect(
      orders.advance('s1', USER, 'o1', { status: 'accepted' }),
    ).rejects.toThrow(word);
  });
});

/** The SQL itself needs a database; these keep the properties the API relies on from being edited away. */
describe('the reservation SQL', () => {
  const sql = readFileSync(
    join(
      __dirname,
      '../../supabase/pending/20270110000001_seller_stock_reservation.sql',
    ),
    'utf8',
  );

  it('locks before reading availability and keeps the functions server side', () => {
    expect(sql.indexOf('ORDER BY id FOR UPDATE')).toBeGreaterThan(0);
    expect(sql).toContain('pg_advisory_xact_lock');
    for (const fn of [
      'place_gear_order',
      'confirm_gear_order',
      'release_expired_gear_holds',
      'cancel_seller_order',
    ])
      expect(sql).toMatch(
        new RegExp(`REVOKE ALL ON FUNCTION ${fn}\\(.*anon, authenticated`),
      );
    expect(sql).not.toMatch(/^\s*(DROP TABLE|TRUNCATE)/im);
  });
});
