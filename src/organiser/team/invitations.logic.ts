import { createHash, randomBytes } from 'crypto';

export const INVITATION_DAYS = 7;
export const ACCEPT_PATH = '/organisers/accept-invite';

/** A fresh one-time token (256 random bits, URL safe). It is shown once and never stored. */
export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

/** What is stored instead of the token. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function acceptPath(token: string): string {
  return `${ACCEPT_PATH}?token=${encodeURIComponent(token)}`;
}

export function expiryFrom(now: Date, days = INVITATION_DAYS): Date {
  return new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
}

export type InvitationState = 'pending' | 'accepted' | 'revoked' | 'expired';

export function invitationState(
  row: {
    accepted_at: string | null;
    revoked_at: string | null;
    expires_at: string;
  },
  now: Date,
): InvitationState {
  if (row.revoked_at) return 'revoked';
  if (row.accepted_at) return 'accepted';
  return new Date(row.expires_at).getTime() <= now.getTime()
    ? 'expired'
    : 'pending';
}

export function sameEmail(a: string | null, b: string | null): boolean {
  return !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** True when a PostgREST/Postgres error means the table or column does not exist yet (SQL not applied). */
export function isMissingSchema(
  error: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!error) return false;
  if (['42P01', '42703', 'PGRST204', 'PGRST205'].includes(error.code ?? ''))
    return true;
  return /does not exist|schema cache|Could not find the/i.test(
    error.message ?? '',
  );
}

/** An enum value that the database does not have yet (finance, check_in, viewer before the SQL is applied). */
export function isMissingEnumValue(
  error: { code?: string; message?: string } | null | undefined,
): boolean {
  return (
    !!error &&
    (error.code === '22P02' ||
      /invalid input value for enum/i.test(error.message ?? ''))
  );
}
