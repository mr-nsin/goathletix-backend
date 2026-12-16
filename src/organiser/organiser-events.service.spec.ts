import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { OrganiserEventsService } from './organiser-events.service';
import type { SupabaseService } from '../supabase.service';

type Result = { data: unknown; error: unknown };
type Call = { table: string; method: string; args: unknown[] };

/** Each from() takes the next queued result; every builder call is recorded. */
function serviceWith(...results: Result[]) {
  const calls: Call[] = [];
  const from = (table: string) => {
    const result = results.shift() ?? { data: null, error: null };
    const builder: Record<string, unknown> = {
      then: (done: (r: Result) => unknown) =>
        Promise.resolve(result).then(done),
    };
    for (const method of [
      'select',
      'insert',
      'update',
      'delete',
      'eq',
      'in',
      'order',
      'single',
      'maybeSingle',
    ]) {
      builder[method] = (...args: unknown[]) => {
        calls.push({ table, method, args });
        return builder;
      };
    }
    return builder;
  };
  const service = new OrganiserEventsService({
    client: { from },
  } as unknown as SupabaseService);
  const argsOf = (table: string, method: string) =>
    calls
      .filter((c) => c.table === table && c.method === method)
      .map((c) => c.args);
  return { service, argsOf };
}

const ok = (data: unknown): Result => ({ data, error: null });
const fail = (code: string, message = 'db'): Result => ({
  data: null,
  error: { code, message },
});

const input = {
  event_name: 'Pune Monsoon 10K',
  sport_type: 'running' as const,
  start_date: '2027-01-10',
  city: 'Pune',
  state: 'Maharashtra',
  venue: 'Race Course',
  categories: [
    { label: '10K', price_inr: 800 },
    { label: '5K', price_inr: 500, capacity: 200 },
  ],
};

describe('OrganiserEventsService', () => {
  it('lists only the events of the organiser', async () => {
    const { service, argsOf } = serviceWith(ok([{ id: 'e1' }]));
    await expect(service.list('o1')).resolves.toEqual([{ id: 'e1' }]);
    expect(argsOf('events', 'eq')).toContainEqual(['organizer_id', 'o1']);
  });

  it('hides another organiser event as not found', async () => {
    const { service, argsOf } = serviceWith(ok(null));
    await expect(service.get('o1', 'e9')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(argsOf('events', 'eq')).toContainEqual(['organizer_id', 'o1']);
  });

  it('creates a draft with its ticket categories', async () => {
    const { service, argsOf } = serviceWith(ok({ id: 'e1' }), ok(null));
    await expect(service.create('o1', 'u1', input)).resolves.toEqual({
      id: 'e1',
    });
    const row = argsOf('events', 'insert')[0][0] as Record<string, unknown>;
    expect(row).toMatchObject({
      organizer_id: 'o1',
      created_by: 'u1',
      publication_status: 'draft',
      ticketing_mode: 'platform',
      end_date: '2027-01-10',
      price_min_inr: 500,
      price_max_inr: 800,
      distance_options: ['10K', '5K'],
    });
    expect(row).not.toHaveProperty('categories');
    expect(argsOf('event_categories', 'insert')[0][0]).toMatchObject([
      { event_id: 'e1', label: '10K', sort_order: 0 },
      { event_id: 'e1', label: '5K', sort_order: 1 },
    ]);
  });

  it('removes the draft when its categories are rejected', async () => {
    const { service, argsOf } = serviceWith(
      ok({ id: 'e1' }),
      fail('23505'),
      ok(null),
    );
    await expect(service.create('o1', 'u1', input)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(argsOf('events', 'delete')).toHaveLength(1);
    expect(argsOf('events', 'eq')).toContainEqual(['id', 'e1']);
  });

  it('refuses to edit an event that is no longer a draft', async () => {
    const { service, argsOf } = serviceWith(
      ok({ id: 'e1', publication_status: 'published' }),
    );
    await expect(
      service.update('o1', 'e1', { city: 'Mumbai' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(argsOf('events', 'update')).toHaveLength(0);
  });

  describe('event page fields', () => {
    const page = {
      ...input,
      description: '<p>Hi</p><script>alert(1)</script>',
      amenities: ['baggage', 'music'],
      schedule_items: [{ day: '2027-01-10', time: '06:00', title: 'Flag off' }],
      categories: [
        {
          label: '10K',
          price_inr: 800,
          ticket_kind: 'addon',
          gender: '',
          required_documents: ['photo_id'],
        },
      ],
      early_bird: [
        { category_label: '10K', price_inr: 600, valid_until: '2026-12-31' },
      ],
    };
    const undefinedColumn = fail(
      '42703',
      'column "schedule_items" does not exist',
    );

    it('writes live columns, sanitised text and mapped vocabulary', async () => {
      const { service, argsOf } = serviceWith(
        ok({ id: 'e1' }),
        ok([{ id: 'c1', label: '10K' }]),
        ok(null),
      );
      await expect(service.create('o1', 'u1', page)).resolves.toEqual({
        id: 'e1',
      });
      const row = argsOf('events', 'insert')[0][0] as Record<string, unknown>;
      expect(row.description).toBe('<p>Hi</p>');
      expect(row.amenities).toEqual(['baggage_counter']);
      expect(row.schedule_items).toHaveLength(1);
      expect(argsOf('event_categories', 'insert')[0][0]).toMatchObject([
        {
          ticket_kind: 'add_on',
          gender: 'open',
          required_documents: ['govt_id'],
        },
      ]);
      expect(argsOf('event_price_tiers', 'insert')[0][0]).toMatchObject([
        { category_id: 'c1', label: 'Early bird', price_inr: 600 },
      ]);
    });

    it('retries without the pending columns and reports them', async () => {
      const { service, argsOf } = serviceWith(
        undefinedColumn,
        ok({ id: 'e1' }),
        ok([{ id: 'c1', label: '10K' }]),
        ok(null),
      );
      await expect(service.create('o1', 'u1', page)).resolves.toEqual({
        id: 'e1',
        unsaved_fields: ['schedule_items'],
      });
      const inserts = argsOf('events', 'insert');
      expect(inserts).toHaveLength(2);
      expect(inserts[0][0]).toHaveProperty('schedule_items');
      expect(inserts[1][0]).not.toHaveProperty('schedule_items');
      expect(inserts[1][0]).toHaveProperty('event_name', 'Pune Monsoon 10K');
    });

    it('does not retry when no pending column was sent', async () => {
      const { service, argsOf } = serviceWith(undefinedColumn);
      await expect(service.create('o1', 'u1', input)).rejects.toThrow();
      expect(argsOf('events', 'insert')).toHaveLength(1);
    });

    it('lists unsaved fields on update after a retry', async () => {
      const draft = ok({ id: 'e1', publication_status: 'draft' });
      const { service, argsOf } = serviceWith(
        draft,
        undefinedColumn,
        ok(null),
        draft,
      );
      const result = await service.update('o1', 'e1', {
        city: 'Mumbai',
        schedule_items: [{ day: 'Day 1', time: '06:00', title: 'Start' }],
      });
      expect(result.unsaved_fields).toEqual(['schedule_items']);
      const updates = argsOf('events', 'update');
      expect(updates[1][0]).toEqual({ city: 'Mumbai' });
    });

    it('reads the event with a plain select when the pending columns are missing', async () => {
      const { service, argsOf } = serviceWith(
        undefinedColumn,
        ok({ id: 'e1', publication_status: 'draft' }),
      );
      await expect(service.get('o1', 'e1')).resolves.toMatchObject({
        id: 'e1',
      });
      const selects = argsOf('events', 'select').map((a) => String(a[0]));
      expect(selects[0]).toContain('schedule_items');
      expect(selects[1]).not.toContain('schedule_items');
    });

    it('stores ticketing mode none as unsaved instead of failing', async () => {
      const draft = ok({ id: 'e1', publication_status: 'draft' });
      const { service } = serviceWith(draft, ok(null), draft);
      const result = await service.update('o1', 'e1', {
        ticketing_mode: 'none',
        city: 'Pune',
      });
      expect(result.unsaved_fields).toEqual(['ticketing_mode']);
    });

    it('requires a link for events registered on the organiser site', async () => {
      const { service } = serviceWith();
      await expect(
        service.create('o1', 'u1', {
          ...input,
          ticketing_mode: 'external' as const,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects an early-bird price for an unknown ticket type', async () => {
      const { service } = serviceWith();
      await expect(
        service.create('o1', 'u1', {
          ...input,
          early_bird: [
            { category_label: '42K', price_inr: 1, valid_until: '2026-12-31' },
          ],
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('edits a ticket type only inside the event, and 404s on a foreign id', async () => {
      const draft = ok({ id: 'e1', publication_status: 'draft' });
      const { service, argsOf } = serviceWith(draft, ok([]));
      await expect(
        service.update('o1', 'e1', {
          categories: [
            {
              id: '4a3f1c3e-7d4b-4d57-9d5e-1f6f5c2a9b10',
              label: 'X',
              price_inr: 5,
            },
          ],
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(argsOf('event_categories', 'eq')).toContainEqual([
        'event_id',
        'e1',
      ]);
    });

    it('does not touch another organiser event on update', async () => {
      const { service, argsOf } = serviceWith(ok(null));
      await expect(
        service.update('o2', 'e1', { city: 'Pune' }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(argsOf('events', 'update')).toHaveLength(0);
    });
  });

  it('passes the database list of missing items back on publish', async () => {
    const message = 'Event cannot be published yet. Missing: refund policy';
    const { service, argsOf } = serviceWith(
      ok({ id: 'e1', publication_status: 'draft' }),
      fail('23514', message),
    );
    await expect(service.publish('o1', 'e1')).rejects.toEqual(
      new UnprocessableEntityException(message),
    );
    expect(argsOf('events', 'eq')).toContainEqual(['organizer_id', 'o1']);
  });
});
