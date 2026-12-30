import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { deliverExtra, type ExtraRow } from './extras.apply';
import { ExtrasService } from './extras.service';
import { fakeDb, type Row } from './fake-db';
import { PaymentsService } from './payments.service';
import { RazorpayClient } from './razorpay.client';
import { RefundsService } from './refunds.service';

const env = { ...process.env };
beforeEach(() => {
  process.env.RAZORPAY_KEY_ID = 'rzp_test_x';
  process.env.RAZORPAY_KEY_SECRET = 'secret';
  delete process.env.PLATFORM_FEE_PCT;
});
afterAll(() => {
  process.env = env;
});

const TOKEN = 'abc123';

function world(extra: Record<string, Row[]> = {}) {
  return fakeDb(
    {
      tickets: [
        {
          id: 't1',
          event_id: 'e1',
          order_id: 'o1',
          category_id: 'c1',
          participant_id: 'p1',
          status: 'confirmed',
          price_inr: 500,
          qr_token: TOKEN,
          events: { organizer_id: 'org1', start_date: '2099-01-01' },
        },
      ],
      events: [
        {
          id: 'e1',
          organizer_id: 'org1',
          start_date: '2099-01-01',
          end_date: null,
          status: 'upcoming',
          publication_status: 'published',
          ticketing_mode: 'platform',
          registration_closes_at: null,
          tax_mode: null,
          gst_rate: null,
          fee_paid_by: 'organizer',
          platform_fee_pct: null,
        },
      ],
      event_settings: [],
      event_fee_items: [
        {
          id: 'f1',
          event_id: 'e1',
          kind: 'addon',
          name: 'T-shirt',
          amount_inr: 300,
          is_active: true,
        },
      ],
      ticket_addons: [],
      event_categories: [
        cat({ id: 'c1', label: 'Short', price_inr: 500 }),
        cat({ id: 'c2', label: 'Long', price_inr: 800 }),
        cat({ id: 'c3', label: 'Juniors', price_inr: 900, max_age: 15 }),
      ],
      participants: [{ id: 'p1', gender: 'female', birth_date: '1990-01-01' }],
      event_form_fields: [],
      orders: [
        {
          id: 'o1',
          user_id: null,
          buyer_name: 'Asha',
          buyer_email: 'a@example.com',
          buyer_phone: '9999999999',
        },
      ],
      order_extras: [],
      payments: [],
      refunds: [],
      organizer_audit_log: [],
      ...extra,
    },
    { unique: { refunds: 'provider_refund_id' } },
  );
}
function cat(row: Row): Row {
  return {
    event_id: 'e1',
    gender: 'open',
    capacity: null,
    slots_taken: 0,
    min_age: null,
    max_age: null,
    ...row,
  };
}

function buying(db = world()) {
  const razorpay = new RazorpayClient();
  const createOrder = jest
    .spyOn(razorpay, 'createOrder')
    .mockResolvedValue({ id: 'rzp_order_1' } as never);
  return {
    db,
    createOrder,
    service: new ExtrasService(db as never, razorpay),
  };
}

const awaiting = (over: Partial<ExtraRow> = {}): ExtraRow => ({
  order_id: 'x1',
  event_id: 'e1',
  ticket_id: 't1',
  kind: 'upgrade',
  addons: [],
  from_category_id: 'c1',
  to_category_id: 'c2',
  label: 'Upgrade to Long',
  status: 'awaiting',
  claimed_at: null,
  ...over,
});

describe('add-ons and upgrades after registration', () => {
  it('offers only what this entry may buy, priced by the server', async () => {
    const offer = await buying().service.offer(TOKEN);
    expect(offer.addons).toEqual([
      { id: 'f1', name: 'T-shirt', amount_inr: 300, total_inr: 300 },
    ]);
    expect(offer.upgrades).toEqual([
      { category_id: 'c2', label: 'Long', difference_inr: 300, total_inr: 300 },
    ]);
  });

  it('charges nothing and says so while payments are not switched on', async () => {
    delete process.env.RAZORPAY_KEY_ID;
    const { service, createOrder, db } = buying();
    await expect(service.offer(TOKEN)).resolves.toMatchObject({
      payments_on: false,
    });
    await expect(
      service.start(TOKEN, {
        kind: 'addon',
        addon_ids: ['f1'],
        expected_total_inr: 300,
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(createOrder).not.toHaveBeenCalled();
    expect(db.tables.orders).toHaveLength(1);
  });

  it('refuses a price the buyer was not shown', async () => {
    await expect(
      buying().service.start(TOKEN, {
        kind: 'upgrade',
        category_id: 'c2',
        expected_total_inr: 1,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('keeps the new order unpaid and the entry unchanged until the money arrives', async () => {
    const { service, db } = buying();
    const out = await service.start(TOKEN, {
      kind: 'upgrade',
      category_id: 'c2',
      expected_total_inr: 300,
    });
    expect(out).toMatchObject({ status: 'created', amount_paise: 30000 });
    expect(db.tables.orders[1]).toMatchObject({
      status: 'cancelled',
      total_inr: 300,
    });
    expect(db.tables.tickets[0].category_id).toBe('c1');
  });

  it('delivers an upgrade once, however often it is told', async () => {
    const db = world({
      order_extras: [{ ...awaiting() }],
      orders: [{ id: 'x1', status: 'cancelled' }],
    });
    await expect(deliverExtra(db.client as never, awaiting())).resolves.toBe(
      'paid',
    );
    expect(db.tables.tickets[0].category_id).toBe('c2');
    expect(db.tables.orders[0].status).toBe('paid');
    await expect(
      deliverExtra(db.client as never, awaiting({ status: 'applied' })),
    ).resolves.toBe('paid');
  });

  it('asks for a refund when the entry was cancelled meanwhile', async () => {
    const db = world({ order_extras: [{ ...awaiting() }] });
    db.tables.tickets[0].status = 'cancelled';
    await expect(deliverExtra(db.client as never, awaiting())).resolves.toBe(
      'refund',
    );
  });

  it('returns the money, once, for a purchase that was replaced', async () => {
    const db = world({
      order_extras: [{ ...awaiting({ status: 'expired' }) }],
      payments: [
        {
          id: 'p9',
          order_id: 'x1',
          provider: 'razorpay',
          provider_order_id: 'ro',
          amount_inr: 300,
          status: 'created',
        },
      ],
    });
    const razorpay = new RazorpayClient();
    const refund = jest
      .spyOn(razorpay, 'refund')
      .mockResolvedValue({ id: 'rf1', status: 'processed' } as never);
    const service = new PaymentsService(db as never, razorpay, {
      refund: jest.fn(),
      bookingConfirmed: jest.fn(),
    } as never);
    const payment = {
      id: 'pay_9',
      amount: 30000,
      currency: 'INR',
      order_id: 'ro',
      status: 'captured',
    } as never;
    const row = { ...db.tables.payments[0] } as never;
    await expect(service.settle(row, payment)).resolves.toMatchObject({
      status: 'refunded',
    });
    await service.settle(row, payment);
    expect(refund).toHaveBeenCalledTimes(1);
    expect(db.tables.tickets[0].category_id).toBe('c1');
  });
});

describe('refunding a later purchase', () => {
  const setup = (status = 'cancelled') => {
    const db = world({
      order_extras: [{ ...awaiting({ status: 'applied' }) }],
      orders: [{ id: 'x1', fee_inr: 30 }],
      payments: [
        {
          id: 'p9',
          order_id: 'x1',
          provider: 'razorpay',
          provider_payment_id: 'pay_9',
          amount_inr: 330,
          status: 'captured',
        },
      ],
    });
    db.tables.tickets[0].status = status;
    const razorpay = new RazorpayClient();
    const refund = jest
      .spyOn(razorpay, 'refund')
      .mockResolvedValue({ id: 'rf1', status: 'processed' } as never);
    const service = new RefundsService(
      db as never,
      razorpay,
      { markRefunded: jest.fn() } as never,
      { refund: jest.fn() } as never,
    );
    return { service, refund };
  };

  it('RefundsController.sendExtra refuses another organiser', async () => {
    const { service, refund } = setup();
    await expect(
      service.sendExtra('org2', 'e1', 'x1', 'u1'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(refund).not.toHaveBeenCalled();
  });

  it('refunds what was paid without the platform fee, and no more', async () => {
    const { service, refund } = setup();
    await expect(
      service.sendExtra('org1', 'e1', 'x1', 'u1', 301),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.sendExtra('org1', 'e1', 'x1', 'u1'),
    ).resolves.toMatchObject({ amount_inr: 300 });
    await expect(
      service.sendExtra('org1', 'e1', 'x1', 'u1'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(refund).toHaveBeenCalledTimes(1);
  });

  it('waits until the entry is cancelled', async () => {
    await expect(
      setup('confirmed').service.sendExtra('org1', 'e1', 'x1', 'u1'),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
