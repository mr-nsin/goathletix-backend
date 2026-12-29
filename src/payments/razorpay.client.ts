import { Injectable } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';

const BASE = 'https://api.razorpay.com/v1';

export interface RazorpayKeys {
  keyId: string;
  keySecret: string;
  webhookSecret: string | null;
}

/** Null until both API keys are set. Read from the environment only. */
export function razorpayKeys(
  env: NodeJS.ProcessEnv = process.env,
): RazorpayKeys | null {
  const keyId = env.RAZORPAY_KEY_ID?.trim();
  const keySecret = env.RAZORPAY_KEY_SECRET?.trim();
  if (!keyId || !keySecret) return null;
  return {
    keyId,
    keySecret,
    webhookSecret: env.RAZORPAY_WEBHOOK_SECRET?.trim() || null,
  };
}

export function validSignature(
  secret: string,
  payload: string | Buffer,
  signature: unknown,
): boolean {
  if (typeof signature !== 'string') return false;
  const want = Buffer.from(
    createHmac('sha256', secret).update(payload).digest('hex'),
  );
  const got = Buffer.from(signature);
  return want.length === got.length && timingSafeEqual(want, got);
}

export interface RazorpayPayment {
  id: string;
  order_id: string | null;
  amount: number;
  currency: string;
  status: string;
  method?: string | null;
}

export interface RazorpayRefund {
  id: string;
  payment_id: string;
  amount: number;
  status: string;
  notes?: Record<string, string> | null;
}

/** `definite` is true when Razorpay refused the request, so nothing happened. False means the outcome is unknown. */
export class RazorpayError extends Error {
  constructor(
    message: string,
    public readonly definite: boolean,
  ) {
    super(message);
  }
}

@Injectable()
export class RazorpayClient {
  /** Replaced in tests: no test ever reaches the live API. */
  fetchImpl: typeof fetch = (input, init) => fetch(input, init);

  createOrder(
    amountPaise: number,
    receipt: string,
    notes: Record<string, string>,
  ) {
    return this.call<{ id: string; amount: number }>('POST', '/orders', {
      amount: amountPaise,
      currency: 'INR',
      receipt,
      notes,
      payment_capture: 1,
    });
  }

  fetchPayment(paymentId: string) {
    return this.call<RazorpayPayment>(
      'GET',
      `/payments/${encodeURIComponent(paymentId)}`,
    );
  }

  capture(paymentId: string, amountPaise: number) {
    return this.call<RazorpayPayment>(
      'POST',
      `/payments/${encodeURIComponent(paymentId)}/capture`,
      { amount: amountPaise, currency: 'INR' },
    );
  }

  refund(
    paymentId: string,
    amountPaise: number,
    notes: Record<string, string>,
    idempotencyKey: string,
  ) {
    return this.call<RazorpayRefund>(
      'POST',
      `/payments/${encodeURIComponent(paymentId)}/refund`,
      { amount: amountPaise, notes },
      { 'X-Refund-Idempotency': idempotencyKey },
    );
  }

  private async call<T>(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    extra: Record<string, string> = {},
  ): Promise<T> {
    const keys = razorpayKeys();
    if (!keys) throw new RazorpayError('payments are not switched on', true);
    let res: Response;
    try {
      res = await this.fetchImpl(`${BASE}${path}`, {
        method,
        headers: {
          authorization: `Basic ${Buffer.from(`${keys.keyId}:${keys.keySecret}`).toString('base64')}`,
          'content-type': 'application/json',
          ...extra,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new RazorpayError('Razorpay could not be reached', false);
    }
    const json = (await res.json().catch(() => null)) as
      (T & { error?: { code?: string; description?: string } }) | null;
    if (!res.ok || !json)
      throw new RazorpayError(
        json?.error?.description ?? `Razorpay answered ${res.status}`,
        res.status >= 400 && res.status < 500,
      );
    return json;
  }
}
