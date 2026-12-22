import { createHash, randomBytes } from 'crypto';

/** Plaintext key prefix: `ga_` plus 32 base64url characters of random. */
export const KEY_PREFIX = 'ga_';
const RAW_BYTES = 24; // 24 bytes -> 32 base64url chars (no padding)

/** Generate a new plaintext API key. Shown to the organiser once and never stored. */
export function generateApiKey(): string {
  const raw = randomBytes(RAW_BYTES).toString('base64url');
  return `${KEY_PREFIX}${raw}`;
}

/** sha256 hex of the plaintext key. The hash is what we store and look up. */
export function hashApiKey(plaintext: string): string {
  return createHash('sha256').update(plaintext).digest('hex');
}

/** First 8 characters of the plaintext key (includes the `ga_` prefix), shown next to the row. */
export function keyPrefixForDisplay(plaintext: string): string {
  return plaintext.slice(0, 8);
}
