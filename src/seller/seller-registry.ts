/**
 * Seller route registry (GA-075). Mirrors the organiser ownership registry for `seller/:sellerId/...`:
 * every seller route must have an entry here that names a test in seller-tenant.spec.ts proving an id
 * owned by another seller is refused (404) or never read or written. seller-routes.spec.ts fails when
 * a route has no entry, when an entry names a route that is gone, or when the named test is missing.
 */
export type SellerOwnership = { test: string } | { sellerOnly: string };

const t = (id: string): SellerOwnership => ({ test: id });

export const SELLER_OWNERSHIP: Record<string, SellerOwnership> = {
  'SellerStoreController.upload': {
    sellerOnly:
      'stores a file under a path that starts with :sellerId; no record ids are read or written',
  },
  'SellerStoreController.uploadVideo': {
    sellerOnly:
      'stores a file under a path that starts with :sellerId; no record ids are read or written',
  },
  'SellerStoreController.profile': t('SellerStoreController.profile'),
  'SellerStoreController.updateProfile': t(
    'SellerStoreController.updateProfile',
  ),
  'SellerStoreController.storefront': t('SellerStoreController.storefront'),
  'SellerStoreController.saveStorefront': t(
    'SellerStoreController.saveStorefront',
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
  'SellerStoreController.order': t('SellerStoreController.order'),
  'SellerStoreController.advanceOrder': t('SellerStoreController.advanceOrder'),
  'SellerStoreController.decideReturn': t('SellerStoreController.decideReturn'),
  'SellerStoreController.cancelOrder': t('SellerStoreController.cancelOrder'),
  'SellerStoreController.restoreProduct': t(
    'SellerStoreController.restoreProduct',
  ),
  'SellerStoreController.listCoupons': t('SellerStoreController.listCoupons'),
  'SellerStoreController.createCoupon': {
    sellerOnly: 'inserts a coupon owned by :sellerId; the body carries no ids',
  },
  'SellerStoreController.updateCoupon': t('SellerStoreController.updateCoupon'),
  'SellerStoreController.replyReview': t('SellerStoreController.replyReview'),
  'SellerStoreController.questions': t('SellerStoreController.questions'),
  'SellerStoreController.answerQuestion': t(
    'SellerStoreController.answerQuestion',
  ),
  'SellerStoreController.insights': t('SellerStoreController.insights'),
  'SellerStoreController.auditLog': t('SellerStoreController.auditLog'),
  'SellerStoreController.notifications': t(
    'SellerStoreController.notifications',
  ),
  'SellerStoreController.helpList': t('SellerStoreController.helpList'),
  'SellerStoreController.askHelp': t('SellerStoreController.askHelp'),
  'SellerStoreController.submitKyc': t('SellerStoreController.submitKyc'),
  'SellerStoreController.invitations': t('SellerStoreController.invitations'),
  'SellerStoreController.invite': t('SellerStoreController.invite'),
  'SellerStoreController.revokeInvitation': t(
    'SellerStoreController.revokeInvitation',
  ),
  'SellerStoreController.changeMember': t('SellerStoreController.changeMember'),
  'SellerStoreController.removeMember': t('SellerStoreController.removeMember'),
};

/**
 * How the organiser route-matrix spec classifies the seller controllers (it must know every route
 * outside organiser/:organizerId). `seller` routes sit behind SellerManagerGuard.
 */
export const SELLER_CLASSIFICATION: Record<
  string,
  { kind: 'public' | 'user' | 'staff' | 'seller'; why: string }
> = {
  'ShopController.products': {
    kind: 'public',
    why: 'approved products of active stores; public throttle',
  },
  'StoreController.store': {
    kind: 'public',
    why: 'active store and its approved products; public throttle',
  },
  'StoreController.product': {
    kind: 'public',
    why: 'approved product of an active store; public throttle',
  },
  'StoreController.track': {
    kind: 'public',
    why: 'counts a view or click on an approved product; public throttle',
  },
  'StoreController.ask': {
    kind: 'user',
    why: 'question saved under the caller, on an approved product only',
  },
  'StaffSellersController.sellers': {
    kind: 'staff',
    why: 'platform staff allowlist',
  },
  'StaffSellersController.decideSeller': {
    kind: 'staff',
    why: 'platform staff allowlist',
  },
  'StaffSellersController.productQueue': {
    kind: 'staff',
    why: 'platform staff allowlist',
  },
  'StaffSellersController.reviewProduct': {
    kind: 'staff',
    why: 'platform staff allowlist',
  },
  'StaffSellersController.helpQueue': {
    kind: 'staff',
    why: 'platform staff allowlist',
  },
  'StaffSellersController.replyHelp': {
    kind: 'staff',
    why: 'platform staff allowlist',
  },
  'SellerController.me': {
    kind: 'user',
    why: 'sellers of the caller only (owner_id or an active membership of the caller)',
  },
  'SellerController.agreement': {
    kind: 'user',
    why: 'the configured agreement version and link; no store data',
  },
  'SellerController.accept': {
    kind: 'user',
    why: 'single-use token bound to the invited email',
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
