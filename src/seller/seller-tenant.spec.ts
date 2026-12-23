import { HttpException } from '@nestjs/common';
import { SellerCommerceService } from './seller-commerce.service';
import { SellerProductsService } from './seller-products.service';
import { SellerService } from './seller.service';
import { eqs, fakeSupabase, isWrite, type Query } from './seller.testkit';

/**
 * Tenant isolation for the seller routes. The service key bypasses row security, so each service must
 * scope its own queries. Every case runs a method with ids that belong to some OTHER seller against a
 * database where the caller's seller owns nothing, and checks that the call is refused with 404 (or
 * answers empty), that every query is filtered by the caller's seller, and that nothing was written.
 * Case ids are the keys of seller-registry.ts.
 */
const SELLER = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const FOREIGN_PRODUCT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const FOREIGN_VARIANT = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const scoped = (q: Query) =>
  eqs(q).some(
    ([col, val]) =>
      val === SELLER &&
      (/(^|\.)seller_id$/.test(col) || (q.table === 'sellers' && col === 'id')),
  );

const dto = <T>(v: object) => v as unknown as T;

async function refused(p: Promise<unknown>) {
  const r = await p.then(
    () => 'resolved' as const,
    (e: unknown) => e,
  );
  expect(r).not.toBe('resolved');
  expect(r).toBeInstanceOf(HttpException);
  expect((r as HttpException).getStatus()).toBe(404);
}

function env() {
  // Nothing exists for this seller: every lookup comes back empty.
  const w = fakeSupabase(() => null);
  return {
    ...w,
    products: new SellerProductsService(w.supabase),
    commerce: new SellerCommerceService(w.supabase),
    seller: new SellerService(w.supabase),
  };
}

function expectIsolated(queries: Query[]) {
  expect(queries.length).toBeGreaterThan(0);
  expect(queries.filter((q) => !scoped(q)).map((q) => q.table)).toEqual([]);
  expect(queries.filter(isWrite)).toHaveLength(0);
}

describe('seller tenant isolation: ids owned by another seller', () => {
  it('SellerStoreController.getProduct', async () => {
    const e = env();
    await refused(e.products.get(SELLER, FOREIGN_PRODUCT));
    expectIsolated(e.queries);
  });
  it('SellerStoreController.updateProduct', async () => {
    const e = env();
    await refused(
      e.products.update(
        SELLER,
        USER,
        FOREIGN_PRODUCT,
        dto({ title: 'Hijack' }),
      ),
    );
    expectIsolated(e.queries);
  });
  it('SellerStoreController.submitProduct', async () => {
    const e = env();
    await refused(e.products.submit(SELLER, USER, FOREIGN_PRODUCT));
    expect(e.queries.filter(isWrite)).toHaveLength(0);
    expect(e.queries.filter((q) => q.table === 'products').every(scoped)).toBe(
      true,
    );
  });
  it('SellerStoreController.archiveProduct', async () => {
    const e = env();
    await refused(e.products.archive(SELLER, USER, FOREIGN_PRODUCT));
    expectIsolated(e.queries);
  });
  it('SellerStoreController.listVariants', async () => {
    const e = env();
    await refused(e.products.variants(SELLER, FOREIGN_PRODUCT));
    expectIsolated(e.queries);
  });
  it('SellerStoreController.createVariant', async () => {
    const e = env();
    await refused(
      e.products.createVariant(
        SELLER,
        USER,
        FOREIGN_PRODUCT,
        dto({ sku: 'X1' }),
      ),
    );
    expectIsolated(e.queries);
  });
  it('SellerStoreController.updateStock', async () => {
    const e = env();
    await refused(
      e.products.updateVariant(
        SELLER,
        USER,
        FOREIGN_PRODUCT,
        FOREIGN_VARIANT,
        dto({ stock_qty: 9999 }),
      ),
    );
    expectIsolated(e.queries);
  });
  it('SellerStoreController.updateVariant', async () => {
    const e = env();
    await refused(
      e.products.updateVariant(
        SELLER,
        USER,
        FOREIGN_PRODUCT,
        FOREIGN_VARIANT,
        dto({ price_inr: 1 }),
      ),
    );
    expectIsolated(e.queries);
  });
  it('SellerStoreController.deleteVariant', async () => {
    const e = env();
    await refused(
      e.products.deleteVariant(SELLER, USER, FOREIGN_PRODUCT, FOREIGN_VARIANT),
    );
    expectIsolated(e.queries);
  });
  it('a variant of the seller own product is not reachable through another product id', async () => {
    // The product exists for the seller, but the variant lookup (which must also match the product id and the seller) is empty.
    const w = fakeSupabase((q) =>
      q.table === 'products'
        ? { id: FOREIGN_PRODUCT, seller_id: SELLER, review_status: 'draft' }
        : null,
    );
    const svc = new SellerProductsService(w.supabase);
    await refused(
      svc.deleteVariant(SELLER, USER, FOREIGN_PRODUCT, FOREIGN_VARIANT),
    );
    const lookup = w.queries.find((q) => q.table === 'product_variants')!;
    expect(eqs(lookup)).toEqual(
      expect.arrayContaining([
        ['product_id', FOREIGN_PRODUCT],
        ['products.seller_id', SELLER],
      ]),
    );
    expect(w.queries.filter(isWrite)).toHaveLength(0);
  });
});

describe('seller tenant isolation: lists and reads stay inside the seller', () => {
  it('SellerStoreController.profile', async () => {
    const e = env();
    await refused(e.seller.profile(SELLER));
    expectIsolated(e.queries);
  });
  it('SellerStoreController.updateProfile', async () => {
    const e = env();
    await refused(
      e.seller.updateProfile(SELLER, USER, dto({ name: 'Renamed' })),
    );
    // The update itself is filtered by id = the caller seller and the dto cannot carry another id.
    const update = e.queries.find(isWrite)!;
    expect(eqs(update)).toEqual([['id', SELLER]]);
  });
  it('SellerStoreController.overview', async () => {
    const e = env();
    await e.commerce.overview(SELLER);
    expectIsolated(e.queries);
  });
  it('SellerStoreController.listProducts', async () => {
    const e = env();
    await e.products.list(SELLER, dto({ q: 'a%b,c', status: 'approved' }));
    expectIsolated(e.queries);
  });
  it('SellerStoreController.orders', async () => {
    const e = env();
    await e.commerce.orders(SELLER, dto({}));
    expectIsolated(e.queries);
  });
  it('SellerStoreController.returns', async () => {
    const e = env();
    await e.commerce.returns(SELLER, dto({}));
    expectIsolated(e.queries);
  });
  it('SellerStoreController.reviews', async () => {
    const e = env();
    await e.commerce.reviews(SELLER, dto({}));
    expectIsolated(e.queries);
  });
  it('SellerStoreController.payouts', async () => {
    const e = env();
    await e.commerce.payouts(SELLER, dto({}));
    expectIsolated(e.queries);
  });
  it('SellerStoreController.team', async () => {
    const e = env();
    await e.commerce.team(SELLER, USER);
    expectIsolated(e.queries);
  });
});
