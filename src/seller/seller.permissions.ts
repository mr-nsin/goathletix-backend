import { SetMetadata } from '@nestjs/common';

/**
 * Seller permission map (GA-075). The database stores club_role values on seller_members
 * (owner / admin / member); the dashboard calls them Owner / Manager / Staff.
 * The frontend mirrors this table in src/lib/seller/permissions.ts: keep the two in step.
 */
export const SELLER_ROLES = ['owner', 'manager', 'staff'] as const;
export type SellerRole = (typeof SELLER_ROLES)[number];

export const SELLER_PERMISSIONS = [
  'profile.read',
  'profile.write',
  'products.read',
  'products.write',
  'products.submit',
  'inventory.write',
  'orders.read',
  'returns.read',
  'reviews.read',
  'payouts.read',
  'team.read',
  'overview.read',
  'orders.write',
  'returns.write',
  'reviews.write',
  'coupons.read',
  'coupons.write',
  'audit.read',
  'help.use',
  'team.write',
  'kyc.write',
] as const;
export type SellerPermission = (typeof SELLER_PERMISSIONS)[number];

/**
 * owner: everything.
 * manager: everything except changing the team and sending business (KYC) details.
 * staff: look, pack and ship orders, and update stock. No listing edits, no submit, no money, no profile writes.
 */
export const SELLER_ROLE_PERMISSIONS: Record<
  SellerRole,
  readonly SellerPermission[]
> = {
  owner: SELLER_PERMISSIONS,
  manager: SELLER_PERMISSIONS.filter(
    (p) => p !== 'team.write' && p !== 'kyc.write',
  ),
  staff: [
    'orders.write',
    'help.use',
    'overview.read',
    'profile.read',
    'products.read',
    'inventory.write',
    'orders.read',
    'returns.read',
    'reviews.read',
  ],
};

export const SELLER_ROLE_LABELS: Record<SellerRole, string> = {
  owner: 'Owner',
  manager: 'Manager',
  staff: 'Staff',
};

export const SELLER_PERMISSION_LABELS: Record<SellerPermission, string> = {
  'profile.read': 'view the store details',
  'profile.write': 'change the store details',
  'products.read': 'view products',
  'products.write': 'create or edit products',
  'products.submit': 'submit or archive products',
  'inventory.write': 'update stock',
  'orders.read': 'view orders',
  'returns.read': 'view returns',
  'reviews.read': 'view reviews',
  'payouts.read': 'view payouts',
  'team.read': 'view the team',
  'overview.read': 'view the overview',
  'orders.write': 'update orders',
  'returns.write': 'respond to returns',
  'reviews.write': 'reply to reviews and questions',
  'coupons.read': 'view coupons',
  'coupons.write': 'create or change coupons',
  'audit.read': 'view the activity log',
  'help.use': 'ask for help',
  'team.write': 'change the team',
  'kyc.write': 'send business details',
};

/** Maps the stored club_role (or a dashboard name) to a seller role. Unknown means no access. */
export function normaliseSellerRole(
  stored: string | null | undefined,
): SellerRole | null {
  switch (stored) {
    case 'owner':
      return 'owner';
    case 'admin':
    case 'manager':
      return 'manager';
    case 'member':
    case 'staff':
      return 'staff';
    default:
      return null;
  }
}

export function sellerRoleHas(
  role: SellerRole | null,
  permission: SellerPermission,
): boolean {
  return role !== null && SELLER_ROLE_PERMISSIONS[role].includes(permission);
}

export function sellerDenialMessage(
  role: SellerRole | null,
  permission: SellerPermission,
): string {
  const you = role ? `Your role (${SELLER_ROLE_LABELS[role]})` : 'Your role';
  return `${you} cannot ${SELLER_PERMISSION_LABELS[permission]}. Ask the store owner.`;
}

export const SELLER_PERMISSION_KEY = 'seller:permission';

/** Marks a route (or controller) with the permission it needs. Read by SellerManagerGuard. */
export const RequireSellerPermission = (permission: SellerPermission) =>
  SetMetadata(SELLER_PERMISSION_KEY, permission);
