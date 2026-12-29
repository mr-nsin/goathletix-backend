import { createHmac } from 'crypto';
import {
  ConflictException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { resetLifecycleWarnings } from '../registrations/registration-lifecycle';
import { fakeDb, type Row } from './fake-db';
import { PaymentsService } from './payments.service';
import { RazorpayClient, RazorpayError } from './razorpay.client';

const hmac = (secret: string, body: string) =>
  createHmac('sha256', secret).update(body).digest('hex');

function setup(over: { order?: Row; ticket?: Row; missing?: string[] } = {}) {
  const tickets: Row[] = [
    {
      id: 't1',
      order_id: 'o1',
      event_id: 'e1',
      status: 'reserved',
      reserved_until: new Date(Date.now() + 600_000).toISOString(),
      waiver_accepted_at: null,
      ...over.ticket,
    },
  ];
  const order: Row = {
    id: 'o1',
    order_number: 'GA-1',
    status: 'pending_payment',
    total_inr: 500,
    paid_at: null,
    event_context_id: 'e1',
    ...over.order,
  };
  Object.defineProperty(order, 'tickets', {
    enumerable: true,
    get: () => tickets.filter((t) => t.order_id === 'o1'),
  });
  const db = fakeDb(
    { orders: [order], tickets, payments: [], refunds: [] },
    { unique: { refunds: 'provider_refund_id' }, missing: over.missing },
  );
  const razorpay = new RazorpayClient();
  razorpay.fetchImpl = () => {
    throw new Error('no test may call Razorpay');
  };
  const createOrder = jest
    .spyOn(razorpay, 'createOrder')
    .mockResolvedValue({ id: 'order_R1', amount: 50000 });
  const fetchPayment = jest.spyOn(razorpay, 'fetchPayment').mockResolvedValue({
    id: 'pay_1',
    order_id: 'order_R1',
    amount: 50000,
    currency: 'INR',
    status: 'captured',
  });
  const refund = jest.spyOn(razorpay, 'refund').mockResolvedValue({
    id: 'rfnd_1',
    payment_id: 'pay_1',
    amount: 50000,
    status: 'processed',
  });
  const notify = { bookingConfirmed: jest.fn(), refund: jest.fn() };
  const service = new PaymentsService(db as never, razorpay, notify as never);
  return {
    db,
    order,
    tickets,
    service,
    createOrder,
    fetchPayment,
    refund,
    notify,
  };
}

const callback = {
  razorpay_order_id: 'order_R1',
  razorpay_payment_id: 'pay_1',
  razorpay_signature: hmac('secret', 'order_R1|pay_1'),
};

function webhookBody(event = 'payment.captured', amount = 50000) {
  const raw = Buffer.from(
    JSON.stringify({
      event,
      payload: {
        payment: {
          entity: {
            id: 'pay_1',
            order_id: 'order_R1',
            amount,
            currency: 'INR',
            status: 'captured',
          },
        },
      },
    }),
  );
  return { raw, signature: hmac('hook', raw.toString()) };
}

describe('PaymentsService', () => {
  const saved = { ...process.env };
  beforeEach(() => {
    resetLifecycleWarnings();
    process.env.RAZORPAY_KEY_ID = 'rzp_test_x';
    process.env.RAZORPAY_KEY_SECRET = 'secret';
    process.env.RAZORPAY_WEBHOOK_SECRET = 'hook';
  });
  afterAll(() => {
    process.env = saved;
  });

  it('says payments are off without keys and never calls the provider', async () => {
    delete process.env.RAZORPAY_KEY_ID;
    const s = setup();
    expect(s.service.config()).toEqual({ enabled: false, key_id: null });
    await expect(s.service.createCheckout('o1')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(s.createOrder).not.toHaveBeenCalled();
  });

  it('takes the amount from the order and reuses the open provider order', async () => {
    const s = setup();
    const first = await s.service.createCheckout('o1');
    const second = await s.service.createCheckout('o1');
    expect(first).toMatchObject({
      razorpay_order_id: 'order_R1',
      amount_paise: 50000,
      key_id: 'rzp_test_x',
    });
    expect(second).toMatchObject({ razorpay_order_id: 'order_R1' });
    expect(s.createOrder).toHaveBeenCalledTimes(1);
    expect(s.createOrder).toHaveBeenCalledWith(50000, 'GA-1', {
      order_id: 'o1',
    });
  });

  it('refuses to start a payment once the seat hold has ended', async () => {
    const s = setup({
      ticket: { reserved_until: new Date(Date.now() - 1000).toISOString() },
    });
    await expect(s.service.createCheckout('o1')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(s.createOrder).not.toHaveBeenCalled();
  });

  it('rejects a callback signed with anything but the key secret', async () => {
    const s = setup();
    await s.service.createCheckout('o1');
    await expect(
      s.service.verify({
        ...callback,
        razorpay_signature: hmac('wrong', 'order_R1|pay_1'),
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(s.tickets[0].status).toBe('reserved');
  });

  it('confirms once when the callback and the webhook both arrive, and again', async () => {
    const s = setup();
    await s.service.createCheckout('o1');
    await expect(s.service.verify(callback)).resolves.toEqual({
      status: 'paid',
      order_id: 'o1',
    });
    const hook = webhookBody();
    await s.service.webhook(hook.raw, hook.signature);
    await s.service.webhook(hook.raw, hook.signature);
    expect(s.tickets[0].status).toBe('confirmed');
    expect(s.order.status).toBe('paid');
    expect(s.notify.bookingConfirmed).toHaveBeenCalledTimes(1);
    expect(s.refund).not.toHaveBeenCalled();
  });

  it('refuses a webhook whose signature is not over the raw body', async () => {
    const s = setup();
    const hook = webhookBody();
    await expect(
      s.service.webhook(Buffer.from(`${hook.raw.toString()} `), hook.signature),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      s.service.webhook(undefined, hook.signature),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('does not confirm a payment of the wrong amount', async () => {
    const s = setup();
    await s.service.createCheckout('o1');
    const hook = webhookBody('payment.captured', 100);
    await s.service.webhook(hook.raw, hook.signature);
    expect(s.tickets[0].status).toBe('reserved');
  });

  it('returns the money once when the seats were released before it arrived', async () => {
    const s = setup();
    await s.service.createCheckout('o1');
    s.tickets[0].status = 'cancelled';
    s.order.status = 'cancelled';
    const hook = webhookBody();
    await s.service.webhook(hook.raw, hook.signature);
    await s.service.webhook(hook.raw, hook.signature);
    await expect(s.service.verify(callback)).resolves.toMatchObject({
      status: 'refunded',
    });
    expect(s.refund).toHaveBeenCalledTimes(1);
    expect(s.refund.mock.calls[0][1]).toBe(50000);
    expect(s.db.tables.refunds).toHaveLength(1);
  });

  it('keeps the webhook failing while the automatic refund is refused, then retries', async () => {
    const s = setup();
    await s.service.createCheckout('o1');
    s.tickets[0].status = 'cancelled';
    s.order.status = 'cancelled';
    s.refund.mockRejectedValueOnce(new RazorpayError('no balance', true));
    const hook = webhookBody();
    await expect(s.service.webhook(hook.raw, hook.signature)).rejects.toThrow(
      'Could not return the payment',
    );
    await s.service.webhook(hook.raw, hook.signature);
    expect(s.refund).toHaveBeenCalledTimes(2);
  });

  it('never auto-refunds an entry the organiser cancelled after it was paid', async () => {
    const s = setup();
    await s.service.createCheckout('o1');
    await s.service.verify(callback);
    s.tickets[0].status = 'cancelled';
    const hook = webhookBody();
    await s.service.webhook(hook.raw, hook.signature);
    expect(s.refund).not.toHaveBeenCalled();
  });

  it('leaves the booking for the webhook when the provider cannot be reached', async () => {
    const s = setup();
    await s.service.createCheckout('o1');
    s.fetchPayment.mockRejectedValueOnce(new RazorpayError('down', false));
    await expect(s.service.verify(callback)).resolves.toMatchObject({
      status: 'processing',
    });
  });

  it('says payments are off while the payments table is missing', async () => {
    const s = setup({ missing: ['payments'] });
    await expect(s.service.createCheckout('o1')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
