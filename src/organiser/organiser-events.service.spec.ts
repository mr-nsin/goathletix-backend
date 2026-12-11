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
