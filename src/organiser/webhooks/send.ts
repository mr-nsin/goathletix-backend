import { createHmac } from 'crypto';
import { request } from 'https';
import { isIP, type LookupFunction } from 'net';
import {
  bare,
  checkTarget,
  UnsafeAddress,
  type Resolve,
} from './address-guard';

export const SEND_TIMEOUT_MS = 8000;
export const MAX_BODY_BYTES = 16 * 1024;
/** The answer is not needed, only its status: stop reading past this. */
const MAX_RESPONSE_BYTES = 4 * 1024;

/** `t=<unix seconds>,v1=<hex HMAC-SHA256 of "t.body">`. Receivers should refuse an old `t`. */
export function signature(
  secret: string,
  body: string,
  seconds: number,
): string {
  const mac = createHmac('sha256', secret)
    .update(`${seconds}.${body}`)
    .digest('hex');
  return `t=${seconds},v1=${mac}`;
}

export interface SendResult {
  ok: boolean;
  status: number | null;
  /** Short and safe to show: never the response body. */
  error: string | null;
}

export interface SendInput {
  url: string;
  secret: string;
  deliveryId: string;
  eventType: string;
  body: string;
}

export type Transport = typeof request;

/** One POST. No redirects (a 3xx is a failure), a hard timeout, pinned to the checked address. Never throws. */
export async function sendWebhook(
  input: SendInput,
  resolve?: Resolve,
  transport: Transport = request,
): Promise<SendResult> {
  if (Buffer.byteLength(input.body) > MAX_BODY_BYTES)
    return { ok: false, status: null, error: 'Message too large' };
  let target: Awaited<ReturnType<typeof checkTarget>>;
  try {
    target = await checkTarget(input.url, resolve);
  } catch (e) {
    return {
      ok: false,
      status: null,
      error: e instanceof UnsafeAddress ? e.message : 'Address check failed',
    };
  }
  const { url, address } = target;
  const host = bare(url.hostname);
  const pinned: LookupFunction = (_host, options, done) => {
    if (options.all) done(null, [address]);
    else done(null, address.address, address.family);
  };
  const seconds = Math.floor(Date.now() / 1000);
  return new Promise<SendResult>((finish) => {
    try {
      const req = transport(
        {
          protocol: 'https:',
          hostname: host,
          servername: isIP(host) ? undefined : host,
          port: url.port || 443,
          path: `${url.pathname}${url.search}`,
          method: 'POST',
          agent: false,
          lookup: pinned,
          signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
          headers: {
            'content-type': 'application/json',
            'content-length': Buffer.byteLength(input.body),
            'user-agent': 'GoAthletix-Webhooks/1',
            'x-goathletix-event': input.eventType,
            'x-goathletix-delivery': input.deliveryId,
            'x-goathletix-signature': signature(
              input.secret,
              input.body,
              seconds,
            ),
          },
        },
        (res) => {
          const status = res.statusCode ?? 0;
          const ok = status >= 200 && status < 300;
          let seen = 0;
          res.on('data', (chunk: Buffer) => {
            seen += chunk.length;
            if (seen > MAX_RESPONSE_BYTES) res.destroy();
          });
          res.on('error', () => undefined);
          res.resume();
          finish({
            ok,
            status,
            error: ok
              ? null
              : status >= 300 && status < 400
                ? 'Redirects are not followed'
                : `Answered ${status}`,
          });
        },
      );
      req.on('error', (e: Error & { code?: string }) =>
        finish({
          ok: false,
          status: null,
          error:
            e.name === 'AbortError' || e.code === 'ABORT_ERR'
              ? 'Timed out'
              : 'Could not connect',
        }),
      );
      req.end(input.body);
    } catch {
      finish({ ok: false, status: null, error: 'Could not connect' });
    }
  });
}
