/* eslint-disable @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment -- a hand-made Supabase fake */
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { approvedApplication, assertOnSpot, sameName } from './entry-gate';

/** One canned answer per table; every filter returns the same chain. */
function client(rows: Record<string, unknown>) {
  return {
    from(table: string) {
      const result = { data: rows[table] ?? null, error: null };
      const chain: any = {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        limit: () => Promise.resolve(result),
        maybeSingle: () => Promise.resolve(result),
      };
      return chain;
    },
  } as any;
}

const application = {
  id: 'a1',
  name: 'Asha Rao',
  email: 'asha@example.com',
  status: 'approved',
  order_id: null,
};
const booking = (over: Record<string, unknown> = {}) => ({
  application_token: 't'.repeat(32),
  buyer: { email: 'Asha@Example.com' },
  seats: [{ participant: { full_name: '  asha   rao ' } }],
  ...over,
});

describe('entry gate', () => {
  it('compares names without case or extra spaces', () => {
    expect(sameName('Asha  Rao', ' asha rao')).toBe(true);
    expect(sameName('Asha Rao', 'Asha R')).toBe(false);
  });

  it('accepts an approved application for the same person', async () => {
    await expect(
      approvedApplication(
        client({ event_applications: application }),
        'e1',
        booking(),
      ),
    ).resolves.toEqual({ id: 'a1', previousOrderId: null });
  });

  it.each([
    ['unknown link', null, {}],
    ['not yet approved', { ...application, status: 'pending' }, {}],
    ['rejected', { ...application, status: 'rejected' }, {}],
    ['another email', application, { buyer: { email: 'x@example.com' } }],
    [
      'another person',
      application,
      { seats: [{ participant: { full_name: 'Ravi' } }] },
    ],
    [
      'two places',
      application,
      {
        seats: [
          { participant: { full_name: 'Asha Rao' } },
          { participant: { full_name: 'Asha Rao' } },
        ],
      },
    ],
  ])('refuses %s', async (_, row, over) => {
    await expect(
      approvedApplication(
        client({ event_applications: row }),
        'e1',
        booking(over),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('refuses a used approval but allows the same checkout retried', async () => {
    const rows = {
      event_applications: { ...application, order_id: 'o1' },
      tickets: [{ id: 't1' }],
      orders: { idempotency_key: 'key-12345678' },
    };
    await expect(
      approvedApplication(client(rows), 'e1', booking()),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      approvedApplication(
        client(rows),
        'e1',
        booking({ idempotency_key: 'key-12345678' }),
      ),
    ).resolves.toEqual({ id: 'a1', previousOrderId: 'o1' });
  });

  it('frees the approval when the earlier order lapsed', async () => {
    const rows = {
      event_applications: { ...application, order_id: 'o1' },
      tickets: [],
    };
    await expect(
      approvedApplication(client(rows), 'e1', booking()),
    ).resolves.toEqual({ id: 'a1', previousOrderId: 'o1' });
  });

  it('opens the desk only for the exact link while it is switched on', async () => {
    const token = 'k'.repeat(32);
    const on = client({ event_onspot: { token, enabled: true } });
    const off = client({ event_onspot: { token, enabled: false } });
    await expect(assertOnSpot(on, 'e1', token)).resolves.toBe(true);
    for (const [c, t] of [
      [on, 'z'.repeat(32)],
      [off, token],
      [client({}), token],
    ] as const)
      await expect(assertOnSpot(c, 'e1', t)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
  });
});
