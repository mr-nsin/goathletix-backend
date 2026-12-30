import 'reflect-metadata';
import { HttpException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CancelOrderDto } from './dto/seller-ops.dto';
import { ListProductsQueryDto } from './dto/seller.dto';
import { SellerOrdersService } from './seller-orders.service';
import { SellerProductsService } from './seller-products.service';
import { fakeSupabase, isWrite, type Query, written } from './seller.testkit';

const SELLER = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const ORDER = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const PRODUCT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const status = async (p: Promise<unknown>) => {
  const e: unknown = await p.then(
    () => null,
    (x: unknown) => x,
  );
  return (e as HttpException).getStatus();
};

function orders(state: string, answer: { data?: unknown; error?: unknown }) {
  const w = fakeSupabase((q: Query) => {
    if (q.table === 'order_items') return [{ product_id: PRODUCT }];
    if (q.table === 'product_variants')
      return [
        {
          stock_qty: 9,
          reserved_qty: 0,
          low_stock_threshold: 2,
          is_active: true,
        },
      ];
    if (q.table === 'seller_orders') {
      const columns = String(q.ops.find(([n]) => n === 'select')?.[1][0]);
      return columns.startsWith('cancelled_at')
        ? [{ cancel_reason: 'No stock', refund_due_inr: 999 }]
        : { data: { id: ORDER, status: state }, error: null };
    }
    return [];
  });
  const calls: [string, unknown][] = [];
  w.supabase.client.rpc = ((fn: string, args: unknown) => {
    calls.push([fn, args]);
    return Promise.resolve({ data: null, error: null, ...answer });
  }) as never;
  return { ...w, calls, service: new SellerOrdersService(w.supabase) };
}

describe('cancelling a seller order', () => {
  it('asks the database to release the stock, records the refund as due and refreshes the label', async () => {
    const e = orders('accepted', { data: 'cancelled' });
    const out = await e.service.cancel(SELLER, USER, ORDER, 'No stock');
    expect(e.calls).toEqual([
      [
        'cancel_seller_order',
        {
          p_seller: SELLER,
          p_order: ORDER,
          p_actor: USER,
          p_reason: 'No stock',
        },
      ],
    ]);
    expect(out).toMatchObject({ refund_due_inr: 999, cancel_supported: true });
    const label = e.queries.find((q) => q.table === 'products' && isWrite(q))!;
    expect(written(label)).toEqual({ stock_status: 'in_stock' });
    // Money is never written here.
    expect(
      e.queries.filter((q) => ['payments', 'refunds'].includes(q.table)),
    ).toEqual([]);
  });

  it('refuses a shipped order without calling the database function', async () => {
    const e = orders('shipped', { data: 'cancelled' });
    expect(await status(e.service.cancel(SELLER, USER, ORDER, 'Late'))).toBe(
      409,
    );
    expect(e.calls).toEqual([]);
  });

  it('refuses when the order moved on in the meantime', async () => {
    const e = orders('packed', { data: 'not_cancellable' });
    expect(await status(e.service.cancel(SELLER, USER, ORDER, 'Late'))).toBe(
      409,
    );
    expect(e.queries.filter(isWrite)).toEqual([]);
  });

  it('answers 503 until the SQL is applied', async () => {
    const e = orders('pending', { error: { code: 'PGRST202' } });
    expect(await status(e.service.cancel(SELLER, USER, ORDER, 'Late'))).toBe(
      503,
    );
  });

  it('needs a reason', async () => {
    const errors = await validate(
      plainToInstance(CancelOrderDto, { reason: ' ' }),
    );
    expect(errors).toHaveLength(1);
  });
});

describe('restoring an archived product', () => {
  const service = (isActive: boolean) => {
    const w = fakeSupabase((q) =>
      q.table === 'products'
        ? { data: { id: PRODUCT, is_active: isActive }, error: null }
        : [],
    );
    return { ...w, products: new SellerProductsService(w.supabase) };
  };

  it('brings it back as a draft only', async () => {
    const e = service(false);
    await e.products.restore(SELLER, USER, PRODUCT);
    const update = e.queries.find((q) => q.table === 'products' && isWrite(q))!;
    expect(written(update)).toEqual({
      is_active: true,
      review_status: 'draft',
      submitted_at: null,
    });
  });

  it('refuses a product that is not archived', async () => {
    const e = service(true);
    expect(await status(e.products.restore(SELLER, USER, PRODUCT))).toBe(409);
    expect(e.queries.filter(isWrite)).toEqual([]);
  });
});

describe('the low stock filter', () => {
  it('accepts only low', async () => {
    expect(
      await validate(plainToInstance(ListProductsQueryDto, { stock: 'low' })),
    ).toEqual([]);
    expect(
      await validate(plainToInstance(ListProductsQueryDto, { stock: 'x' })),
    ).toHaveLength(1);
  });

  it('keeps to the seller and to low or sold out products', async () => {
    const w = fakeSupabase(() => []);
    await new SellerProductsService(w.supabase).list(SELLER, { stock: 'low' });
    const ops = w.queries[0].ops.map(([n, a]) => `${n}:${JSON.stringify(a)}`);
    expect(ops).toContain(`eq:["seller_id","${SELLER}"]`);
    expect(ops).toContain('in:["stock_status",["low","out_of_stock"]]');
  });
});
