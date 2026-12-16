import { ConflictException, NotFoundException } from '@nestjs/common';
import type { SupabaseService } from '../../supabase.service';
import type { OrganiserParticipantsService } from '../organiser-participants.service';
import { EventDayService } from './event-day.service';

type Result = { data: unknown; error: unknown; count?: number };
const ok = (data: unknown, count?: number): Result => ({
  data,
  error: null,
  count,
});
const missing: Result = {
  data: null,
  error: { code: '42P01', message: 'relation does not exist' },
};

/** Each from() takes the next queued result; every call is recorded. */
function setup(results: Result[]) {
  const calls: Array<{ table: string; method: string; args: unknown[] }> = [];
  const from = (table: string) => {
    const result = results.shift() ?? ok(null);
    const b: Record<string, unknown> = {
      then: (done: (r: Result) => unknown) =>
        Promise.resolve(result).then(done),
    };
    for (const m of [
      'select',
      'insert',
      'update',
      'upsert',
      'eq',
      'gt',
      'in',
      'order',
      'range',
      'limit',
      'maybeSingle',
    ])
      b[m] = (...args: unknown[]) => {
        calls.push({ table, method: m, args });
        return b;
      };
    return b;
  };
  const update = jest.fn().mockResolvedValue({ id: 't1' });
  const service = new EventDayService(
    { client: { from } } as unknown as SupabaseService,
    { update } as unknown as OrganiserParticipantsService,
  );
  const argsOf = (table: string, method: string) =>
    calls
      .filter((c) => c.table === table && c.method === method)
      .map((c) => c.args);
  return { service, update, argsOf };
}

const T = '11111111-1111-4111-8111-111111111111';
const event = ok({ id: 'e1' });
const ticket = (status: string) => ok({ id: T, status });
const profile = ok([{ id: 'u1', full_name: 'Ravi' }]);
const done = { ticketId: T, item: 'bib', action: 'done' as const };
const row = (state: string) => ({
  ticket_id: T,
  item: 'bib',
  state,
  at: '2026-12-16T05:00:00.000Z',
  by_user: 'u1',
});

describe('EventDayService', () => {
  it("404s when the event is not the organiser's", async () => {
    const { service } = setup([ok(null)]);
    await expect(service.mark('o1', 'e1', 'u1', done)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('404s when the ticket is not on the event', async () => {
    const { service } = setup([event, ok(null)]);
    await expect(service.mark('o1', 'e1', 'u1', done)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('answers 503 when the tables are missing', async () => {
    const { service } = setup([event, ticket('confirmed'), profile, missing]);
    await expect(service.mark('o1', 'e1', 'u1', done)).rejects.toMatchObject({
      status: 503,
      message: 'Event day tables have not been created yet',
    });
    const again = setup([event, { ...missing, error: { code: 'PGRST205' } }]);
    await expect(again.service.marks('o1', 'e1', {})).rejects.toMatchObject({
      status: 503,
    });
  });

  it('marks done, then returns the original time on a repeat', async () => {
    const first = setup([
      event,
      ticket('confirmed'),
      profile,
      ok(null),
      ok(null),
      ok(null),
    ]);
    const res = await first.service.mark('o1', 'e1', 'u1', done);
    expect(res.verdict).toBe('ok');
    expect(res.mark).toMatchObject({ state: 'done', by_label: 'Ravi' });
    expect(first.argsOf('event_day_log', 'insert')).toHaveLength(1);

    const repeat = setup([
      event,
      ticket('confirmed'),
      profile,
      ok(row('done')),
    ]);
    const again = await repeat.service.mark('o1', 'e1', 'u1', done);
    expect(again).toMatchObject({
      verdict: 'already',
      mark: { at: '2026-12-16T05:00:00.000Z' },
    });
    expect(repeat.argsOf('event_day_marks', 'upsert')).toHaveLength(0);
  });

  it('undo works once, then reports already', async () => {
    const undo = { ...done, action: 'undo' as const };
    const first = setup([
      event,
      ticket('confirmed'),
      profile,
      ok(row('done')),
      ok(null),
      ok(null),
    ]);
    expect((await first.service.mark('o1', 'e1', 'u1', undo)).mark.state).toBe(
      'undone',
    );
    const second = setup([
      event,
      ticket('confirmed'),
      profile,
      ok(row('undone')),
    ]);
    expect((await second.service.mark('o1', 'e1', 'u1', undo)).verdict).toBe(
      'already',
    );
    const never = setup([event, ticket('confirmed'), profile, ok(null)]);
    expect((await never.service.mark('o1', 'e1', 'u1', undo)).verdict).toBe(
      'already',
    );
  });

  it('refused only appends to the log and leaves the state alone', async () => {
    const { service, argsOf } = setup([
      event,
      ticket('confirmed'),
      profile,
      ok(row('done')),
      ok(null),
    ]);
    const res = await service.mark('o1', 'e1', 'u1', {
      ...done,
      action: 'refused',
      note: 'repeat scan',
    });
    expect(res).toMatchObject({
      verdict: 'refused',
      mark: { state: 'done' },
    });
    expect(argsOf('event_day_marks', 'upsert')).toHaveLength(0);
    expect(argsOf('event_day_log', 'insert')[0][0]).toMatchObject({
      action: 'refused',
      note: 'repeat scan',
    });
  });

  it('409s for a cancelled ticket', async () => {
    const { service } = setup([event, ticket('cancelled')]);
    await expect(service.mark('o1', 'e1', 'u1', done)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('refuses an unpaid ticket with payment_pending', async () => {
    const { service, argsOf } = setup([
      event,
      ticket('reserved'),
      profile,
      ok(null),
      ok(null),
    ]);
    const res = await service.mark('o1', 'e1', 'u1', done);
    expect(res).toMatchObject({
      verdict: 'refused',
      reason: 'payment_pending',
    });
    expect(argsOf('event_day_marks', 'upsert')).toHaveLength(0);
  });

  it('checkin stamps the ticket through the participant rule', async () => {
    const { service, update, argsOf } = setup([
      event,
      ticket('confirmed'),
      profile,
      ok(null),
      ok(null), // tickets.update checked_in_by
      ok(null), // upsert
      ok(null), // log
    ]);
    const res = await service.mark('o1', 'e1', 'u1', {
      ...done,
      item: 'checkin',
    });
    expect(res.verdict).toBe('ok');
    expect(update).toHaveBeenCalledWith('o1', T, { checkedIn: true });
    expect(argsOf('tickets', 'update')[0][0]).toEqual({ checked_in_by: 'u1' });
  });

  it('lists marks changed after `since` with a server time', async () => {
    const { service, argsOf } = setup([event, ok([row('done')], 1), profile]);
    const res = await service.marks('o1', 'e1', {
      since: '2026-12-16T04:00:00Z',
      limit: 10,
    });
    expect(argsOf('event_day_marks', 'gt')).toEqual([
      ['at', '2026-12-16T04:00:00Z'],
    ]);
    expect(res.meta).toEqual({ total: 1, page: 1, limit: 10, totalPages: 1 });
    expect(res.data[0].by_label).toBe('Ravi');
    expect(typeof res.server_time).toBe('string');
  });

  it('never uses an email as a label', async () => {
    const { service } = setup([
      event,
      ok([row('done')], 1),
      ok([{ id: 'u1', full_name: 'a@b.com' }]),
    ]);
    const res = await service.marks('o1', 'e1', {});
    expect(res.data[0].by_label).toBe('Volunteer');
  });
});
