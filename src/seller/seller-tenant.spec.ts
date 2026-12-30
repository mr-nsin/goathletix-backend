import { HttpException } from '@nestjs/common';
import { SellerCommerceService } from './seller-commerce.service';
import { SellerCouponsService } from './seller-coupons.service';
import { SellerEngageService } from './seller-engage.service';
import { SellerOrdersService } from './seller-orders.service';
import { SellerTeamService } from './seller-team.service';
import { SellerProductsService } from './seller-products.service';
import { SellerService } from './seller.service';
import {
  eqs,
  fakeSupabase,
  isWrite,
  written,
  type Query,
} from './seller.testkit';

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
    fulfilment: new SellerOrdersService(w.supabase),
    coupons: new SellerCouponsService(w.supabase),
    engage: new SellerEngageService(w.supabase),
    members: new SellerTeamService(w.supabase),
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
  it('SellerStoreController.restoreProduct', async () => {
    const e = env();
    await refused(e.products.restore(SELLER, USER, FOREIGN_PRODUCT));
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
  it('SellerStoreController.storefront', async () => {
    const e = env();
    await refused(e.seller.storefront(SELLER));
    expectIsolated(e.queries);
  });
  it('SellerStoreController.saveStorefront', async () => {
    const e = env();
    await refused(e.seller.saveStorefront(SELLER, USER, [{ type: 'hero' }]));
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

const FOREIGN = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

describe('seller tenant isolation: orders, coupons, questions and team', () => {
  const refusals: [string, (e: ReturnType<typeof env>) => Promise<unknown>][] =
    [
      ['SellerStoreController.order', (e) => e.fulfilment.get(SELLER, FOREIGN)],
      [
        'SellerStoreController.cancelOrder',
        (e) => e.fulfilment.cancel(SELLER, USER, FOREIGN, 'No stock'),
      ],
      [
        'SellerStoreController.advanceOrder',
        (e) =>
          e.fulfilment.advance(SELLER, USER, FOREIGN, { status: 'accepted' }),
      ],
      [
        'SellerStoreController.decideReturn',
        (e) =>
          e.fulfilment.decideReturn(SELLER, USER, FOREIGN, {
            status: 'approved',
          }),
      ],
      [
        'SellerStoreController.updateCoupon',
        (e) =>
          e.coupons.update(SELLER, USER, FOREIGN, dto({ is_active: false })),
      ],
      [
        'SellerStoreController.replyReview',
        (e) => e.engage.reply(SELLER, USER, FOREIGN, 'Thank you'),
      ],
    ];
  for (const [title, call] of refusals)
    it(title, async () => {
      const e = env();
      await refused(call(e));
      expect(e.queries.filter(isWrite)).toHaveLength(0);
      for (const q of e.queries)
        expect(eqs(q).some(([, v]) => v === SELLER)).toBe(true);
    });

  // Writes filtered by the store: a foreign id matches no row, so the answer is 404.
  it('SellerStoreController.answerQuestion', async () => {
    const e = env();
    await refused(e.engage.answer(SELLER, USER, FOREIGN, { answer: 'Yes' }));
    expectScopedWrites(e.queries);
  });
  it('SellerStoreController.revokeInvitation', async () => {
    const e = env();
    await refused(e.members.revoke(SELLER, USER, FOREIGN));
    expectScopedWrites(e.queries);
  });
  it('SellerStoreController.changeMember', async () => {
    const e = env();
    await refused(
      e.members.changeMember(SELLER, USER, FOREIGN, { role: 'staff' }),
    );
    expectScopedWrites(e.queries);
  });
  it('SellerStoreController.removeMember', async () => {
    const e = env();
    await refused(
      e.members.changeMember(SELLER, USER, FOREIGN, { remove: true }),
    );
    expectScopedWrites(e.queries);
  });

  const reads: [string, (e: ReturnType<typeof env>) => Promise<unknown>][] = [
    ['SellerStoreController.listCoupons', (e) => e.coupons.list(SELLER)],
    ['SellerStoreController.questions', (e) => e.engage.questions(SELLER)],
    ['SellerStoreController.insights', (e) => e.engage.insights(SELLER)],
    ['SellerStoreController.auditLog', (e) => e.engage.audit(SELLER)],
    [
      'SellerStoreController.notifications',
      (e) => e.engage.notifications(SELLER),
    ],
    ['SellerStoreController.helpList', (e) => e.engage.help(SELLER)],
    ['SellerStoreController.invitations', (e) => e.members.invitations(SELLER)],
  ];
  for (const [title, call] of reads)
    it(title, async () => {
      const e = env();
      await call(e);
      expect(e.queries.length).toBeGreaterThan(0);
      for (const q of e.queries)
        expect(eqs(q).some(([, v]) => v === SELLER)).toBe(true);
      expect(e.queries.filter(isWrite)).toHaveLength(0);
    });

  // These write rows that carry the store id taken from the guarded path.
  const writes: [string, (e: ReturnType<typeof env>) => Promise<unknown>][] = [
    [
      'SellerStoreController.askHelp',
      (e) =>
        e.engage.askHelp(SELLER, USER, {
          subject: 'Hello',
          message: 'A question for you',
        }),
    ],
    [
      'SellerStoreController.submitKyc',
      (e) =>
        e.seller.submitKyc(
          SELLER,
          USER,
          dto({
            legal_name: 'Acme',
            pan: 'ABCDE1234F',
            account_holder: 'Acme',
            bank_name: 'A Bank',
            ifsc: 'ABCD0123456',
            account_number: '123456789012',
          }),
        ),
    ],
    [
      'SellerStoreController.invite',
      (e) => e.members.invite(SELLER, USER, 'a@example.com', 'staff'),
    ],
  ];
  for (const [title, call] of writes)
    it(title, async () => {
      const e = env();
      await call(e).catch(() => undefined);
      const rows = e.queries
        .filter(isWrite)
        .map((q) => written(q))
        .filter((w) => w && 'seller_id' in w);
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((w) => w?.seller_id === SELLER)).toBe(true);
    });
});

function expectScopedWrites(queries: Query[]) {
  expect(queries.length).toBeGreaterThan(0);
  for (const q of queries)
    expect(eqs(q).some(([, v]) => v === SELLER)).toBe(true);
}
