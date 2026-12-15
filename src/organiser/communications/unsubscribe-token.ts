import { createHmac, timingSafeEqual } from 'crypto';

export interface UnsubscribePayload {
  /** organizer id the message came from (the opt-out is scoped to that organiser) */
  o: string;
  /** channel */
  c: string;
  /** normalised recipient: lower-case email, or the last 10 digits of a mobile number */
  r: string;
}

const b64 = (text: string) => Buffer.from(text, 'utf8').toString('base64url');

/** Lower-cased email, or the last 10 digits of a phone number: the shape message_opt_outs.recipient_norm uses. */
export function normaliseRecipient(channel: string, value: string): string {
  if (channel === 'email') return value.trim().toLowerCase();
  if (channel === 'in_app') return value.trim();
  return value.replace(/\D/g, '').slice(-10);
}

function sign(secret: string, body: string) {
  return createHmac('sha256', secret).update(body).digest('base64url');
}

/** `<payload>.<signature>`. The secret is passed in; the caller fails fast when it is not configured. */
export function createUnsubscribeToken(
  secret: string,
  payload: UnsubscribePayload,
): string {
  const body = b64(JSON.stringify(payload));
  return `${body}.${sign(secret, body)}`;
}

export function readUnsubscribeToken(
  secret: string,
  token: string,
): UnsubscribePayload | null {
  const [body, signature, extra] = token.split('.');
  if (!body || !signature || extra !== undefined) return null;
  const expected = Buffer.from(sign(secret, body));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    return null;
  }
  try {
    const payload = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8'),
    ) as Partial<UnsubscribePayload>;
    if (
      typeof payload.o === 'string' &&
      typeof payload.c === 'string' &&
      typeof payload.r === 'string'
    ) {
      return { o: payload.o, c: payload.c, r: payload.r };
    }
  } catch {
    return null;
  }
  return null;
}
