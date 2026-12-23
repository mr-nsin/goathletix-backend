/**
 * Seller route registry (GA-075). Mirrors the organiser ownership registry for `seller/:sellerId/...`:
 * every seller route must have an entry here that names a test in seller-tenant.spec.ts proving an id
 * owned by another seller is refused (404) or never read or written. seller-routes.spec.ts fails when
 * a route has no entry, when an entry names a route that is gone, or when the named test is missing.
 */
export type SellerOwnership = { test: string } | { sellerOnly: string };

const t = (id: string): SellerOwnership => ({ test: id });

export const SELLER_OWNERSHIP: Record<string, SellerOwnership> = {
  'SellerStoreController.profile': t('SellerStoreController.profile'),
  'SellerStoreController.updateProfile': t(
    'SellerStoreController.updateProfile',
  ),
  'SellerStoreController.overview': t('SellerStoreController.overview'),
  'SellerStoreController.listProducts': t('SellerStoreController.listProducts'),
  'SellerStoreController.createProduct': {
    sellerOnly:
      'inserts a draft owned by :sellerId; the body carries no ids and the seller column is set by the service',
  },
  'SellerStoreController.getProduct': t('SellerStoreController.getProduct'),
  'SellerStoreController.updateProduct': t(
    'SellerStoreController.updateProduct',
  ),
  'SellerStoreController.submitProduct': t(
    'SellerStoreController.submitProduct',
  ),
  'SellerStoreController.archiveProduct': t(
    'SellerStoreController.archiveProduct',
  ),
  'SellerStoreController.listVariants': t('SellerStoreController.listVariants'),
  'SellerStoreController.createVariant': t(
    'SellerStoreController.createVariant',
  ),
  'SellerStoreController.updateStock': t('SellerStoreController.updateStock'),
  'SellerStoreController.updateVariant': t(
    'SellerStoreController.updateVariant',
  ),
  'SellerStoreController.deleteVariant': t(
    'SellerStoreController.deleteVariant',
  ),
  'SellerStoreController.orders': t('SellerStoreController.orders'),
  'SellerStoreController.returns': t('SellerStoreController.returns'),
  'SellerStoreController.reviews': t('SellerStoreController.reviews'),
  'SellerStoreController.payouts': t('SellerStoreController.payouts'),
  'SellerStoreController.team': t('SellerStoreController.team'),
};

/**
 * How the organiser route-matrix spec classifies the seller controllers (it must know every route
 * outside organiser/:organizerId). `seller` routes sit behind SellerManagerGuard.
 */
export const SELLER_CLASSIFICATION: Record<
  string,
  { kind: 'user' | 'seller'; why: string }
> = {
  'SellerController.me': {
    kind: 'user',
    why: 'sellers of the caller only (owner_id or an active membership of the caller)',
  },
  'SellerController.apply': {
    kind: 'user',
    why: 'creates a pending store owned by the caller; the status is forced to pending',
  },
  ...Object.fromEntries(
    Object.keys(SELLER_OWNERSHIP).map((id) => [
      id,
      {
        kind: 'seller' as const,
        why: 'SellerManagerGuard proves membership of :sellerId; services scope by seller_id',
      },
    ]),
  ),
};
