import { HttpException } from '@nestjs/common';
import { SellerProductsService } from './seller-products.service';
import { fakeSupabase, isWrite, written, type Query } from './seller.testkit';

const SELLER = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const PID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const VID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const dto = <T>(v: object) => v as unknown as T;
const product = (over: Record<string, unknown> = {}) => ({
  id: PID,
  seller_id: SELLER,
  title: 'Trail shoe',
  description: 'A light shoe for long trail runs.',
  category: 'shoes',
  price_inr: 4999,
  mrp_inr: 5999,
  image_urls: ['https://cdn.example/a.jpg'],
  external_url: 'https://shop.example/p',
  purchase_mode: 'external_link',
  is_active: true,
  review_status: 'draft',
  ...over,
});

const isProductsWrite = (q: Query) => q.table === 'products' && isWrite(q);
const status = async (p: Promise<unknown>) =>
  await p.then(
    () => 200,
    (e: unknown) => (e as HttpException).getStatus(),
  );

function svc(respond: (q: Query) => unknown) {
  const w = fakeSupabase(respond);
  return { ...w, svc: new SellerProductsService(w.supabase) };
}

describe('create', () => {
  it('always starts as a draft, whatever the body says', async () => {
    const { svc: s, queries } = svc((q) =>
      isProductsWrite(q) ? product() : null,
    );
    await s.create(
      SELLER,
      USER,
      dto({
        title: 'Trail shoe',
        category: 'shoes',
        price_inr: 100,
        external_url: 'https://x.example/p',
        review_status: 'approved',
        is_active: false,
        seller_id: 'other',
        slug: 'hacked',
      }),
    );
    const row = written(queries.find(isProductsWrite)!)!;
    expect(row.review_status).toBe('draft');
    expect(row.is_active).toBe(true);
    expect(row.seller_id).toBe(SELLER);
    expect(row.slug).toBe('trail-shoe');
  });
  it('needs a link unless the product uses checkout', async () => {
    const { svc: s } = svc(() => null);
    expect(
      await status(
        s.create(
          SELLER,
          USER,
          dto({ title: 'Cap', category: 'apparel', price_inr: 100 }),
        ),
      ),
    ).toBe(400);
  });
  it('rejects an MRP below the price', async () => {
    const { svc: s } = svc(() => null);
    expect(
      await status(
        s.create(
          SELLER,
          USER,
          dto({
            title: 'Cap',
            category: 'apparel',
            price_inr: 500,
            mrp_inr: 100,
            external_url: 'https://x.example',
          }),
        ),
      ),
    ).toBe(400);
  });
});

describe('update and moderation', () => {
  it('sends an approved product back to review when the price changes', async () => {
    const { svc: s, queries } = svc((q) =>
      q.table === 'products' ? product({ review_status: 'approved' }) : null,
    );
    const out = await s.update(SELLER, USER, PID, dto({ price_inr: 3999 }));
    const patch = written(queries.find(isProductsWrite)!)!;
    expect(patch.review_status).toBe('pending_review');
    expect(patch.submitted_at).toEqual(expect.any(String));
    expect(out.sent_for_review).toBe(true);
  });
  it('sends it back for a new photo or title as well', async () => {
    const { svc: s, queries } = svc((q) =>
      q.table === 'products' ? product({ review_status: 'approved' }) : null,
    );
    await s.update(SELLER, USER, PID, dto({ title: 'Trail shoe 2' }));
    expect(written(queries.find(isProductsWrite)!)!.review_status).toBe(
      'pending_review',
    );
  });
  it('leaves status alone when a draft is edited', async () => {
    const { svc: s, queries } = svc((q) =>
      q.table === 'products' ? product() : null,
    );
    await s.update(SELLER, USER, PID, dto({ title: 'Trail shoe 2' }));
    expect('review_status' in written(queries.find(isProductsWrite)!)!).toBe(
      false,
    );
  });
  it('never lets a seller write the status', async () => {
    const { svc: s, queries } = svc((q) =>
      q.table === 'products' ? product() : null,
    );
    await s.update(
      SELLER,
      USER,
      PID,
      dto({
        title: 'Trail shoe 2',
        review_status: 'approved',
        review_notes: 'ok',
        is_active: false,
      }),
    );
    const patch = written(queries.find(isProductsWrite)!)!;
    expect(patch.review_status).toBeUndefined();
    expect(patch).not.toHaveProperty('review_notes');
    expect(patch).not.toHaveProperty('is_active');
  });
  it('refuses to edit an archived product', async () => {
    const { svc: s } = svc((q) =>
      q.table === 'products' ? product({ is_active: false }) : null,
    );
    expect(
      await status(s.update(SELLER, USER, PID, dto({ title: 'x y z' }))),
    ).toBe(409);
  });
  it('refuses an empty change', async () => {
    const { svc: s } = svc((q) => (q.table === 'products' ? product() : null));
    expect(await status(s.update(SELLER, USER, PID, dto({})))).toBe(400);
  });
});

describe('submit', () => {
  const respond =
    (p: Record<string, unknown>, variants: unknown[] = []) =>
    (q: Query) => {
      if (q.table === 'sellers') return { status: 'active' };
      if (q.table === 'product_variants') return variants;
      if (q.table === 'products') return p;
      return null;
    };
  it('moves a complete draft to pending_review', async () => {
    const { svc: s, queries } = svc(respond(product()));
    await s.submit(SELLER, USER, PID);
    const w = written(queries.find(isProductsWrite)!)!;
    expect(w.review_status).toBe('pending_review');
    // the update is conditional on the product still being submittable
    expect(queries.find(isProductsWrite)!.ops.some(([n]) => n === 'in')).toBe(
      true,
    );
  });
  it('lists what is missing with a 422', async () => {
    const { svc: s } = svc(
      respond(product({ description: 'short', image_urls: [] })),
    );
    const err = (await s
      .submit(SELLER, USER, PID)
      .catch((e: unknown) => e)) as HttpException;
    expect(err.getStatus()).toBe(422);
    expect(JSON.stringify(err.getResponse())).toContain('At least one photo');
  });
  it('cannot submit an approved or an in-review product', async () => {
    expect(
      await status(
        svc(respond(product({ review_status: 'approved' }))).svc.submit(
          SELLER,
          USER,
          PID,
        ),
      ),
    ).toBe(409);
    expect(
      await status(
        svc(respond(product({ review_status: 'pending_review' }))).svc.submit(
          SELLER,
          USER,
          PID,
        ),
      ),
    ).toBe(409);
  });
  it('accepts changes_requested', async () => {
    const { svc: s } = svc(
      respond(product({ review_status: 'changes_requested' })),
    );
    await expect(s.submit(SELLER, USER, PID)).resolves.toBeDefined();
  });
  it('blocks a suspended store', async () => {
    const { svc: s } = svc((q) =>
      q.table === 'sellers' ? { status: 'suspended' } : product(),
    );
    expect(await status(s.submit(SELLER, USER, PID))).toBe(403);
  });
});

describe('archive', () => {
  it('withdraws a product that is in review', async () => {
    const { svc: s, queries } = svc((q) =>
      q.table === 'products'
        ? product({ review_status: 'pending_review' })
        : null,
    );
    await s.archive(SELLER, USER, PID);
    const w = written(queries.find(isProductsWrite)!)!;
    expect(w).toMatchObject({ is_active: false, review_status: 'draft' });
  });
  it('keeps the review status of other products', async () => {
    const { svc: s, queries } = svc((q) =>
      q.table === 'products' ? product({ review_status: 'approved' }) : null,
    );
    await s.archive(SELLER, USER, PID);
    expect(written(queries.find(isProductsWrite)!)).toEqual({
      is_active: false,
    });
  });
});

describe('variants and stock', () => {
  const variant = (over: Record<string, unknown> = {}) => ({
    id: VID,
    product_id: PID,
    sku: 'S-1',
    stock_qty: 10,
    reserved_qty: 2,
    low_stock_threshold: 5,
    price_inr: null,
    mrp_inr: null,
    is_active: true,
    ...over,
  });
  const world =
    (p = product(), v = variant(), skuRows: unknown[] = []) =>
    (q: Query) => {
      if (q.table === 'products') return p;
      if (q.table === 'product_variants') {
        const wr = isWrite(q);
        if (wr) return v;
        if (q.ops.some(([n, a]) => n === 'eq' && a[0] === 'sku'))
          return skuRows;
        return q.ops.some(([n]) => n === 'maybeSingle') ? v : [v];
      }
      return null;
    };
  it('rejects a SKU another item of the seller already uses', async () => {
    const { svc: s } = svc(world(product(), variant(), [{ id: 'x' }]));
    expect(
      await status(s.createVariant(SELLER, USER, PID, dto({ sku: 'S-1' }))),
    ).toBe(409);
  });
  it('does not send an approved product to review for a stock-only change', async () => {
    const { svc: s, queries } = svc(
      world(product({ review_status: 'approved' })),
    );
    await s.updateVariant(SELLER, USER, PID, VID, dto({ stock_qty: 50 }));
    // Only the derived stock label may be written, never the review status.
    const writes = queries
      .filter((q) => q.table === 'products' && isWrite(q))
      .map((q) => written(q));
    expect(writes.every((w) => w && !('review_status' in w))).toBe(true);
  });
  it('sends an approved product to review when a variant price changes', async () => {
    const { svc: s, queries } = svc(
      world(product({ review_status: 'approved' })),
    );
    const out = await s.updateVariant(
      SELLER,
      USER,
      PID,
      VID,
      dto({ price_inr: 10 }),
    );
    expect(out.sent_for_review).toBe(true);
    expect(
      queries.some(
        (q) =>
          q.table === 'products' &&
          written(q)?.review_status === 'pending_review',
      ),
    ).toBe(true);
  });
  it('will not drop stock below what open orders hold', async () => {
    const { svc: s } = svc(world());
    expect(
      await status(
        s.updateVariant(SELLER, USER, PID, VID, dto({ stock_qty: 1 })),
      ),
    ).toBe(400);
  });
  it('will not delete a variant with held stock', async () => {
    const { svc: s, queries } = svc(world());
    expect(await status(s.deleteVariant(SELLER, USER, PID, VID))).toBe(409);
    expect(
      queries.some(
        (q) =>
          q.table === 'product_variants' && q.ops.some(([n]) => n === 'delete'),
      ),
    ).toBe(false);
  });
  it('deletes a variant with nothing held, qualified by id and product', async () => {
    const { svc: s, queries } = svc(
      world(product(), variant({ reserved_qty: 0 })),
    );
    await s.deleteVariant(SELLER, USER, PID, VID);
    const del = queries.find((q) => q.ops.some(([n]) => n === 'delete'))!;
    expect(del.ops.filter(([n]) => n === 'eq').map(([, a]) => a[0])).toEqual([
      'id',
      'product_id',
    ]);
  });
});
