import * as fs from 'fs';
import * as path from 'path';
import { enumerateRoutes } from '../organiser/route-matrix';
import { SELLER_OWNERSHIP } from './seller-registry';
import { SellerStoreController } from './seller-store.controller';
import {
  SELLER_PERMISSION_KEY,
  SELLER_PERMISSIONS,
} from './seller.permissions';

const routes = enumerateRoutes();
const PREFIX = 'seller/:sellerId';
const sellerRoutes = routes.filter(
  (r) => r.fullPath === PREFIX || r.fullPath.startsWith(`${PREFIX}/`),
);

describe('seller route matrix', () => {
  it('finds the seller routes', () => {
    expect(sellerRoutes.length).toBeGreaterThanOrEqual(19);
  });
  it('puts every route behind SupabaseAuthGuard then SellerManagerGuard', () => {
    const bad = sellerRoutes
      .filter(
        (r) =>
          r.guards.indexOf('SupabaseAuthGuard') < 0 ||
          r.guards.indexOf('SellerManagerGuard') < 0 ||
          r.guards.indexOf('SupabaseAuthGuard') >
            r.guards.indexOf('SellerManagerGuard'),
      )
      .map((r) => r.id);
    expect(bad).toEqual([]);
  });
  it('takes :sellerId and every other :...Id as a UUID', () => {
    const bad: string[] = [];
    for (const r of sellerRoutes)
      for (const p of r.pathParams)
        if (r.uuidPiped[p] !== true) bad.push(`${r.id} :${p}`);
    expect(bad).toEqual([]);
  });
  it('names a real seller permission on every route', () => {
    const bad: string[] = [];
    // The matrix helper reads the organiser key, so read the seller one from the handler directly.
    for (const r of sellerRoutes) {
      const fn = (
        SellerStoreController.prototype as unknown as Record<string, object>
      )[r.handler];
      const perm = Reflect.getMetadata(SELLER_PERMISSION_KEY, fn) as
        string | undefined;
      if (!perm || !(SELLER_PERMISSIONS as readonly string[]).includes(perm))
        bad.push(r.id);
    }
    expect(bad).toEqual([]);
  });
  it('has an ownership entry for every seller route and none for a missing one', () => {
    const ids = new Set(sellerRoutes.map((r) => r.id));
    expect([...ids].filter((id) => !(id in SELLER_OWNERSHIP))).toEqual([]);
    expect(Object.keys(SELLER_OWNERSHIP).filter((id) => !ids.has(id))).toEqual(
      [],
    );
  });
  it('points every entry at a test title that exists in seller-tenant.spec.ts', () => {
    const text = fs.readFileSync(
      path.join(__dirname, 'seller-tenant.spec.ts'),
      'utf8',
    );
    const bad: string[] = [];
    for (const [id, entry] of Object.entries(SELLER_OWNERSHIP)) {
      if ('sellerOnly' in entry) {
        if (entry.sellerOnly.length < 10) bad.push(`${id}: give a reason`);
        continue;
      }
      if (!text.includes(`'${entry.test}'`)) bad.push(`${id}: ${entry.test}`);
    }
    expect(bad).toEqual([]);
  });
  it('lets sellerOnly stand only where the path has no other id', () => {
    const bad = sellerRoutes
      .filter((r) => 'sellerOnly' in (SELLER_OWNERSHIP[r.id] ?? {}))
      .filter((r) => r.pathParams.some((p) => p !== 'sellerId'))
      .map((r) => r.id);
    expect(bad).toEqual([]);
  });
});
