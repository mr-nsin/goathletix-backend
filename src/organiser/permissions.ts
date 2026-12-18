import { SetMetadata } from '@nestjs/common';

/**
 * The organiser permission map (GA-071 WP5). One place says what each team role may do; routes name the
 * permission they need with @RequirePermission() and OrganiserManagerGuard enforces it.
 * The frontend mirrors this table in src/lib/organiser/permissions.ts: keep the two in step.
 */

export const ROLES = [
  'owner',
  'admin',
  'finance',
  'check_in',
  'viewer',
] as const;
export type OrganiserRole = (typeof ROLES)[number];

export const PERMISSIONS = [
  'events.read',
  'events.write',
  'events.publish',
  'participants.read',
  'participants.export',
  'participants.write',
  'payments.mark',
  'checkin.read',
  'checkin.mark',
  'coupons.read',
  'coupons.write',
  'communications.read',
  'communications.send',
  'finance.read',
  'bank.write',
  'team.read',
  'team.manage',
  'settings.read',
  'settings.write',
  'audit.read',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ADMIN_EXCLUDED: Permission[] = ['bank.write', 'team.manage'];

/**
 * owner: everything.
 * admin: everything except bank.write (bank and PAN) and team.manage. Team changes stay owner-only
 *   because TeamService already enforces that, and promoting to owner is never offered.
 * finance: money and registrant data, read only. No check-in, coupons write, comms or settings.
 * check_in: the check-in desk only (checkin.read lists the people it needs, nothing more).
 * viewer: read-only, no export, no money, no audit.
 */
export const ROLE_PERMISSIONS: Record<OrganiserRole, readonly Permission[]> = {
  owner: PERMISSIONS,
  admin: PERMISSIONS.filter((p) => !ADMIN_EXCLUDED.includes(p)),
  finance: [
    'events.read',
    'participants.read',
    'participants.export',
    'coupons.read',
    'finance.read',
    'settings.read',
  ],
  check_in: ['checkin.read', 'checkin.mark'],
  viewer: [
    'events.read',
    'participants.read',
    'coupons.read',
    'settings.read',
    'team.read',
  ],
};

export const PERMISSION_LABELS: Record<Permission, string> = {
  'events.read': 'view events',
  'events.write': 'create or edit events',
  'events.publish': 'publish, pause, cancel or postpone events',
  'participants.read': 'view participants',
  'participants.export': 'export participant lists',
  'participants.write': 'add, edit or cancel participants',
  'payments.mark': 'mark a registration as paid',
  'checkin.read': 'see the check-in list',
  'checkin.mark': 'check people in',
  'coupons.read': 'view coupons',
  'coupons.write': 'create or change coupons',
  'communications.read': 'view messages sent',
  'communications.send': 'send messages to participants',
  'finance.read': 'view payment and bank details',
  'bank.write': 'change bank account or PAN',
  'team.read': 'view the team',
  'team.manage': 'invite people or change roles',
  'settings.read': 'view event settings',
  'settings.write': 'change settings',
  'audit.read': 'view the activity log',
};

export const ROLE_LABELS: Record<OrganiserRole, string> = {
  owner: 'Owner',
  admin: 'Admin',
  finance: 'Finance',
  check_in: 'Check-in',
  viewer: 'Viewer',
};

/** Roles that may be handed out by an invitation or a role change. Owners are never invited. */
export const ASSIGNABLE_ROLES = [
  'admin',
  'finance',
  'check_in',
  'viewer',
] as const;

/**
 * Turns the stored role into one the map knows. `member` (the original club_role value) behaves as
 * viewer; anything unknown has no access at all.
 */
export function normaliseRole(
  stored: string | null | undefined,
): OrganiserRole | null {
  if (!stored) return null;
  if (stored === 'member') return 'viewer';
  return (ROLES as readonly string[]).includes(stored)
    ? (stored as OrganiserRole)
    : null;
}

export function roleHas(
  role: OrganiserRole | null,
  permission: Permission,
): boolean {
  return role !== null && ROLE_PERMISSIONS[role].includes(permission);
}

export function rolesWith(permission: Permission): OrganiserRole[] {
  return ROLES.filter((r) => ROLE_PERMISSIONS[r].includes(permission));
}

/** The plain 403 text: what was needed and who has it. */
export function denialMessage(
  role: OrganiserRole | null,
  permission: Permission,
): string {
  const who = rolesWith(permission)
    .map((r) => ROLE_LABELS[r])
    .join(', ');
  const you = role ? `Your role (${ROLE_LABELS[role]})` : 'Your role';
  return `${you} cannot ${PERMISSION_LABELS[permission]}. This needs the "${permission}" permission, given to: ${who}.`;
}

export const PERMISSION_KEY = 'organiser:permission';

/** Marks a route (or a whole controller) with the permission it needs. Read by OrganiserManagerGuard. */
export const RequirePermission = (permission: Permission) =>
  SetMetadata(PERMISSION_KEY, permission);
