import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'crypto';

/**
 * Webhook signing secrets at rest: AES-256-GCM with a key derived from WEBHOOK_SECRET_KEY. The database then holds no
 * usable secret. A row without the prefix was stored before this and is read as it is.
 */

const PREFIX = 'enc:v1:';
const MIN_KEY_LENGTH = 32;

function key(env: NodeJS.ProcessEnv): Buffer | null {
  const raw = env.WEBHOOK_SECRET_KEY?.trim() ?? '';
  return raw.length >= MIN_KEY_LENGTH
    ? createHash('sha256').update(raw).digest()
    : null;
}

export const canSealSecrets = (env: NodeJS.ProcessEnv = process.env) =>
  key(env) !== null;

export function sealSecret(
  secret: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const k = key(env);
  if (!k) throw new Error('WEBHOOK_SECRET_KEY is not set');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', k, iv);
  const data = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return (
    PREFIX +
    Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64url')
  );
}

/** Throws when the key is missing or is not the one the secret was sealed with. */
export function openSecret(
  stored: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  if (!stored.startsWith(PREFIX)) return stored;
  const k = key(env);
  if (!k) throw new Error('WEBHOOK_SECRET_KEY is not set');
  const raw = Buffer.from(stored.slice(PREFIX.length), 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', k, raw.subarray(0, 12), {
    authTagLength: 16,
  });
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([
    decipher.update(raw.subarray(28)),
    decipher.final(),
  ]).toString('utf8');
}
