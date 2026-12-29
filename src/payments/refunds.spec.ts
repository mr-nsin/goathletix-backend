import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { fakeDb, type Row } from './fake-db';
import { entryPaid, ruleFor, suggestedRefund } from './refund-rules';
import { LedgerService } from './ledger.service';
import { RazorpayClient, RazorpayError } from './razorpay.client';
import { RefundsService } from './refunds.service';

function setup(cancellation: Row = {}) {
  const db = fakeDb(
    {
      tickets: [
        {
          id: 't1',
          event_id: 'e1',
          order_id: 'o1',
          price_inr: 500,
          discount_inr: 0,
          events: { organizer_id: 'org1', start_date: '2099-01-01' },
        },
      ],
      orders: [{ id: 'o1', tax_inr: 0 }],
      event_settings: [
        {
          event_id: 'e1',
          cancellation_rules: [{ days_before: 7, refund_pct: 50 }],
        },
      ],
      registration_cancellations: [
        {
          id: 'c1',
          event_id: 'e1',
          ticket_id: 't1',
          order_id: 'o1',
          status: 'completed',
          refund_amount_inr: 250,
          refund_status: 'pending',
          ...cancellation,
        },
      ],
      payments: [
        {
          id: 'p1',
          order_id: 'o1',
          provider: 'razorpay',
          provider_payment_id: 'pay_1',
          amount_inr: 500,
          status: 'captured',
        },
      ],
      refunds: [],
      organizer_audit_log: [],
    },
    { unique: { refunds: 'provider_refund_id' } },
  );
  const razorpay = new RazorpayClient();
  const refund = jest.spyOn(razorpay, 'refund').mockResolvedValue({
    id: 'rfnd_1',
    payment_id: 'pay_1',
    amount: 25000,
    status: 'processed',
  });
  const payments = { markRefunded: jest.fn() };
  const notify = { refund: jest.fn() };
  const service = new RefundsService(
    db as never,
    razorpay,
    payments as never,
    notify as never,
  );
  return { db, service, refund, notify };
}

describe('add-on orders', () => {
  it('LedgerController.addons refuses another organiser', async () => {
    const db = fakeDb({
      events: [{ id: 'e1', organizer_id: 'org1' }],
      ticket_addons: [
        {
          ticket_id: 't1',
          name_snapshot: 'Tee',
          amount_inr: 300,
          tickets: {
            event_id: 'e1',
            ticket_number: 'GA-1-1',
            attendee_name: 'A',
            status: 'confirmed',
          },
        },
      ],
    });
    const ledger = new LedgerService(db as never);
    await expect(ledger.addons('org2', 'e1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(ledger.addons('org1', 'e1')).resolves.toMatchObject({
      data: [{ name: 'Tee', attendee_name: 'A' }],
    });
  });
});

describe('refunds', () => {
  const saved = { ...process.env };
  beforeAll(() => {
    process.env.RAZORPAY_KEY_ID = 'rzp_test_x';
    process.env.RAZORPAY_KEY_SECRET = 'secret';
  });
  afterAll(() => {
    process.env = saved;
  });

  it('applies the earliest deadline still met, and nothing after the last', () => {
    const rules = [
      { days_before: 7, refund_pct: 50 },
      { days_before: 30, refund_pct: 90 },
    ];
    expect(ruleFor(rules, 45)?.refund_pct).toBe(90);
    expect(ruleFor(rules, 30)?.refund_pct).toBe(90);
    expect(ruleFor(rules, 8)?.refund_pct).toBe(50);
    expect(ruleFor(rules, 6)).toBeNull();
    expect(suggestedRefund(rules, 6, 500)).toEqual({ pct: 0, amountInr: 0 });
    expect(suggestedRefund([], 45, 500)).toBeNull();
  });

  it('counts add-ons and the entry share of GST as paid', () => {
    const lines = [
      { id: 'a', price_inr: 500, discount_inr: 100, addons_inr: 100 },
      { id: 'b', price_inr: 500, discount_inr: 0, addons_inr: 0 },
    ];
    expect(entryPaid('a', lines, 180)).toBe(590);
  });

  it('RefundsController.quote refuses another organiser', async () => {
    const s = setup();
    await expect(s.service.quote('org2', 'e1', 't1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(s.service.quote('org1', 'e1', 't1')).resolves.toMatchObject({
      paid_inr: 500,
      suggested_inr: 250,
      can_refund_online: true,
    });
  });

  it('RefundsController.send refuses another organiser', async () => {
    const s = setup();
    await expect(
      s.service.send('org2', 'e1', 'c1', 'u1'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(s.refund).not.toHaveBeenCalled();
  });

  it('sends the recorded amount once', async () => {
    const s = setup();
    await s.service.send('org1', 'e1', 'c1', 'u1');
    await expect(
      s.service.send('org1', 'e1', 'c1', 'u1'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(s.refund).toHaveBeenCalledTimes(1);
    expect(s.refund.mock.calls[0].slice(0, 2)).toEqual(['pay_1', 25000]);
    expect(s.notify.refund).toHaveBeenCalledWith('o1', 250);
  });

  it('refuses more than was paid', async () => {
    const s = setup();
    await expect(
      s.service.send('org1', 'e1', 'c1', 'u1', 501),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(s.refund).not.toHaveBeenCalled();
  });

  it('frees the claim when the provider refuses, keeps it when the outcome is unknown', async () => {
    const s = setup();
    s.refund.mockRejectedValueOnce(new RazorpayError('no balance', true));
    await expect(
      s.service.send('org1', 'e1', 'c1', 'u1'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(s.db.tables.refunds).toHaveLength(0);
    s.refund.mockRejectedValueOnce(new RazorpayError('timeout', false));
    await expect(s.service.send('org1', 'e1', 'c1', 'u1')).rejects.toThrow();
    await expect(
      s.service.send('org1', 'e1', 'c1', 'u1'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(s.refund).toHaveBeenCalledTimes(2);
  });

  const cancelledEvent = (status = 'cancelled') => {
    const s = setup();
    s.db.tables.events = [{ id: 'e1', organizer_id: 'org1', status }];
    Object.assign(s.db.tables.tickets[0], { status: 'cancelled' });
    return s;
  };

  it('RefundsController.previewAll refuses another organiser and a live event', async () => {
    await expect(
      cancelledEvent().service.eventRefundPreview('org2', 'e1'),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      cancelledEvent('upcoming').service.eventRefundPreview('org1', 'e1'),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      cancelledEvent().service.eventRefundPreview('org1', 'e1'),
    ).resolves.toMatchObject({ entries: 1, amount_inr: 250, by_hand: 0 });
  });

  it('RefundsController.refundAll refuses another organiser and sends each refund once', async () => {
    const s = cancelledEvent();
    await expect(
      s.service.refundCancelledEvent('org2', 'e1', 'u1'),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      s.service.refundCancelledEvent('org1', 'e1', 'u1'),
    ).resolves.toMatchObject({ sent: 1, amount_inr: 250, remaining: 0 });
    await expect(
      s.service.refundCancelledEvent('org1', 'e1', 'u1'),
    ).resolves.toMatchObject({ sent: 0, remaining: 0 });
    expect(s.refund).toHaveBeenCalledTimes(1);
  });
});
