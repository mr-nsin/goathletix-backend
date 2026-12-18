import { ConflictException, NotFoundException } from '@nestjs/common';
import type { SupabaseService } from '../../supabase.service';
import type { OrganiserParticipantsService } from '../organiser-participants.service';
import { EventDayService } from './event-day.service';

type Row = Record<string, unknown>;
type Err = { code: string; message: string } | null;

const T = '11111111-1111-4111-8111-111111111111';
const NOW = '2026-12-16T05:00:00.000Z';

const pathOf = (row: Row, path: string): unknown =>
  path
    .split('.')
    .reduce<unknown>((acc, key) => (acc as Row | undefined)?.[key], row);

/** A small in-memory Supabase: each query runs atomically when awaited, like one SQL statement. */
class FakeDb {
  tables: Record<string, Row[]> = {
    events: [{ id: 'e1', organizer_id: 'o1' }],
    tickets: [{ id: T, event_id: 'e1', status: 'confirmed' }],
    profiles: [
      { id: 'u1', full_name: 'Ravi' },
      { id: 'u2', full_name: 'Meera' },
    ],
    event_day_marks: [],
    event_day_log: [],
  };
  /** Set to make the SQL function look unapplied. */
  rpcMissing = false;
  rpcCalls = 0;
  tableError: Err = null;

  readonly client = {
    from: (table: string) => this.builder(table),
    rpc: (name: string, args: Record<string, unknown>) => {
      this.rpcCalls += 1;
      return Promise.resolve(this.rpc(name, args));
    },
  };

  private builder(table: string) {
    const q = {
      op: 'select' as 'select' | 'insert' | 'update' | 'upsert',
      payload: undefined as Row | Row[] | undefined,
      ignoreDuplicates: false,
      onConflict: '',
      filters: [] as Array<(r: Row) => boolean>,
      order: '',
      from: 0,
      to: Infinity,
      single: false,
      count: false,
      returning: false,
    };
    const b: Record<string, unknown> = {};
    b.select = (_cols?: string, opts?: { count?: string }) => {
      if (q.op === 'select') q.returning = true;
      else q.returning = true;
      q.count = opts?.count === 'exact';
      return b;
    };
    b.insert = (p: Row | Row[]) => ((q.op = 'insert'), (q.payload = p), b);
    b.update = (p: Row) => ((q.op = 'update'), (q.payload = p), b);
    b.upsert = (
      p: Row,
      o?: { onConflict?: string; ignoreDuplicates?: boolean },
    ) => {
      q.op = 'upsert';
      q.payload = p;
      q.onConflict = o?.onConflict ?? '';
      q.ignoreDuplicates = o?.ignoreDuplicates === true;
      return b;
    };
    b.eq = (c: string, v: unknown) => (
      q.filters.push((r) => pathOf(r, c) === v),
      b
    );
    b.gt = (c: string, v: string) => (
      q.filters.push((r) => String(r[c]) > v),
      b
    );
    b.in = (c: string, v: unknown[]) => (
      q.filters.push((r) => v.includes(r[c])),
      b
    );
    b.or = (expr: string) => {
      const terms = expr
        .split(',')
        .map((t) => /^(\w+)\.ilike\.\*(.*)\*$/.exec(t))
        .filter((m): m is RegExpExecArray => !!m);
      q.filters.push((r) =>
        terms.some(([, col, term]) =>
          String((r[col] as string | undefined) ?? '')
            .toLowerCase()
            .includes(term.toLowerCase()),
        ),
      );
      return b;
    };
    b.order = (c: string) => ((q.order = c), b);
    b.range = (f: number, t: number) => ((q.from = f), (q.to = t), b);
    b.limit = (n: number) => ((q.to = n - 1), b);
    b.maybeSingle = () => ((q.single = true), b);
    b.then = (done: (r: unknown) => unknown, fail?: (e: unknown) => unknown) =>
      Promise.resolve(this.run(table, q)).then(done, fail);
    return b;
  }

  private run(
    table: string,
    q: {
      op: string;
      payload?: Row | Row[];
      ignoreDuplicates: boolean;
      onConflict: string;
      filters: Array<(r: Row) => boolean>;
      order: string;
      from: number;
      to: number;
      single: boolean;
      count: boolean;
    },
  ) {
    if (this.tableError)
      return { data: null, error: this.tableError, count: null };
    const rows = this.tables[table] ?? [];
    const match = () => rows.filter((r) => q.filters.every((f) => f(r)));
    if (q.op === 'insert') {
      rows.push(...[q.payload as Row].flat());
      return { data: null, error: null };
    }
    if (q.op === 'upsert') {
      const p = q.payload as Row;
      const keys = q.onConflict.split(',');
      const hit = rows.find((r) => keys.every((k) => r[k] === p[k]));
      if (hit && q.ignoreDuplicates) return { data: [], error: null };
      if (hit) Object.assign(hit, p);
      else rows.push({ ...p });
      return { data: [hit ?? p], error: null };
    }
    if (q.op === 'update') {
      const hits = match();
      hits.forEach((r) => Object.assign(r, q.payload));
      return { data: hits.map((r) => ({ ...r })), error: null };
    }
    let out = match();
    if (q.order)
      out = [...out].sort((a, c) =>
        String(a[q.order]).localeCompare(String(c[q.order])),
      );
    const total = out.length;
    out = out.slice(q.from, q.to + 1);
    if (q.single) return { data: out[0] ?? null, error: null };
    return { data: out, error: null, count: q.count ? total : null };
  }

  private rpc(name: string, a: Record<string, unknown>) {
    if (name !== 'mark_event_day' || this.rpcMissing) {
      return {
        data: null,
        error: { code: 'PGRST202', message: 'no function' },
      };
    }
    const marks = this.tables.event_day_marks;
    const log = this.tables.event_day_log;
    const view = (r: Row | undefined) =>
      r
        ? {
            ticket_id: r.ticket_id,
            item: r.item,
            state: r.state,
            at: r.at,
            by_user: r.by_user,
          }
        : null;
    const find = () =>
      marks.find((r) => r.ticket_id === a.p_ticket_id && r.item === a.p_item);
    const key = a.p_client_mark_id;
    if (key && log.some((l) => l.client_mark_id === key)) {
      return {
        data: { verdict: 'ok', replay: true, mark: view(find()) },
        error: null,
      };
    }
    let row = find();
    let changed = false;
    if (a.p_action === 'done') {
      if (!row) {
        row = {
          event_id: a.p_event_id,
          ticket_id: a.p_ticket_id,
          item: a.p_item,
          state: 'done',
          at: a.p_at,
          by_user: a.p_user,
        };
        marks.push(row);
        changed = true;
      } else if (row.state !== 'done') {
        Object.assign(row, { state: 'done', at: a.p_at, by_user: a.p_user });
        changed = true;
      }
    } else if (row && row.state === 'done') {
      Object.assign(row, { state: 'undone', at: a.p_at, by_user: a.p_user });
      changed = true;
    }
    if (changed) {
      log.push({
        event_id: a.p_event_id,
        ticket_id: a.p_ticket_id,
        item: a.p_item,
        action: a.p_action,
        client_mark_id: key,
        verdict: 'ok',
      });
    }
    return {
      data: {
        verdict: changed ? 'ok' : 'already',
        replay: false,
        mark: view(row),
      },
      error: null,
    };
  }
}

function setup(db = new FakeDb()) {
  const update = jest.fn().mockResolvedValue({ id: T });
  const service = new EventDayService(
    db as unknown as { client: unknown } as SupabaseService,
    { update } as unknown as OrganiserParticipantsService,
  );
  return { db, service, update };
}

const done = { ticketId: T, item: 'bib', action: 'done' as const };
const undo = { ...done, action: 'undo' as const };
const K1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const K2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

describe('EventDayService.mark', () => {
  it("404s when the event is not the organiser's", async () => {
    const { service } = setup();
    await expect(service.mark('o2', 'e1', 'u1', done)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('404s when the ticket is not on the event', async () => {
    const db = new FakeDb();
    db.tables.tickets = [];
    await expect(
      setup(db).service.mark('o1', 'e1', 'u1', done),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('answers 503 when the tables are missing', async () => {
    const db = new FakeDb();
    // Tables vanish after the ticket checks: the function path itself reports 42P01.
    const missing = {
      ...db.client,
      rpc: () =>
        Promise.resolve({
          data: null,
          error: { code: '42P01', message: 'relation does not exist' },
        }),
    };
    const svc = new EventDayService(
      { client: missing } as unknown as SupabaseService,
      { update: jest.fn() } as unknown as OrganiserParticipantsService,
    );
    await expect(svc.mark('o1', 'e1', 'u1', done)).rejects.toMatchObject({
      status: 503,
      message: 'Event day tables have not been created yet',
    });
  });

  it('marks done, then reports already with the original time', async () => {
    const { service, db } = setup();
    const first = await service.mark('o1', 'e1', 'u1', done);
    expect(first.verdict).toBe('ok');
    expect(first.mark).toMatchObject({ state: 'done', by_label: 'Ravi' });
    const again = await service.mark('o1', 'e1', 'u2', done);
    expect(again).toMatchObject({
      verdict: 'already',
      mark: { by_label: 'Ravi', at: first.mark.at },
    });
    expect(db.tables.event_day_log).toHaveLength(1);
  });

  it('undo works once, then reports already; undo of nothing is already', async () => {
    const { service } = setup();
    await service.mark('o1', 'e1', 'u1', done);
    expect((await service.mark('o1', 'e1', 'u1', undo)).mark.state).toBe(
      'undone',
    );
    expect((await service.mark('o1', 'e1', 'u1', undo)).verdict).toBe(
      'already',
    );
    const never = setup();
    expect((await never.service.mark('o1', 'e1', 'u1', undo)).verdict).toBe(
      'already',
    );
  });

  it('refused only appends to the log and leaves the state alone', async () => {
    const { service, db } = setup();
    await service.mark('o1', 'e1', 'u1', done);
    const res = await service.mark('o1', 'e1', 'u1', {
      ...done,
      action: 'refused',
      note: 'repeat scan',
    });
    expect(res).toMatchObject({ verdict: 'refused', mark: { state: 'done' } });
    expect(db.tables.event_day_marks).toHaveLength(1);
    expect(db.tables.event_day_log.at(-1)).toMatchObject({
      action: 'refused',
      note: 'repeat scan',
    });
  });

  it('409s for a cancelled ticket and refuses an unpaid one', async () => {
    const cancelled = new FakeDb();
    cancelled.tables.tickets = [{ id: T, event_id: 'e1', status: 'cancelled' }];
    await expect(
      setup(cancelled).service.mark('o1', 'e1', 'u1', done),
    ).rejects.toBeInstanceOf(ConflictException);
    const unpaid = new FakeDb();
    unpaid.tables.tickets = [{ id: T, event_id: 'e1', status: 'reserved' }];
    const res = await setup(unpaid).service.mark('o1', 'e1', 'u1', done);
    expect(res).toMatchObject({
      verdict: 'refused',
      reason: 'payment_pending',
    });
    expect(unpaid.tables.event_day_marks).toHaveLength(0);
  });

  it('checkin stamps the ticket through the participant rule', async () => {
    const { service, update, db } = setup();
    const res = await service.mark('o1', 'e1', 'u1', {
      ...done,
      item: 'checkin',
    });
    expect(res.verdict).toBe('ok');
    expect(update).toHaveBeenCalledWith('o1', T, { checkedIn: true });
    expect(db.tables.tickets[0].checked_in_by).toBe('u1');
  });
});

describe('EventDayService.mark atomicity (F-37)', () => {
  it.each([
    ['with the SQL function', false],
    ['with the code fallback', true],
  ])(
    'a concurrent double scan yields one ok and one already %s',
    async (_n, missing) => {
      const db = new FakeDb();
      db.rpcMissing = missing;
      const { service } = setup(db);
      const [a, b] = await Promise.all([
        service.mark('o1', 'e1', 'u1', { ...done, clientMarkId: K1 }),
        service.mark('o1', 'e1', 'u2', { ...done, clientMarkId: K2 }),
      ]);
      expect([a.verdict, b.verdict].sort()).toEqual(['already', 'ok']);
      expect(db.tables.event_day_marks).toHaveLength(1);
      expect(db.tables.event_day_log).toHaveLength(1);
      const loser = a.verdict === 'already' ? a : b;
      const winner = a.verdict === 'ok' ? a : b;
      expect(loser.mark.by_label).toBe(winner.mark.by_label);
    },
  );

  it('twenty devices at once still produce exactly one ok (both paths)', async () => {
    for (const missing of [false, true]) {
      const db = new FakeDb();
      db.rpcMissing = missing;
      const { service } = setup(db);
      const results = await Promise.all(
        Array.from({ length: 20 }, (_, i) =>
          service.mark('o1', 'e1', i % 2 ? 'u1' : 'u2', done),
        ),
      );
      expect(results.filter((r) => r.verdict === 'ok')).toHaveLength(1);
      expect(results.filter((r) => r.verdict === 'already')).toHaveLength(19);
    }
  });

  it('a retry with the same client mark id replays ok and never double-counts', async () => {
    const db = new FakeDb();
    const { service } = setup(db);
    const first = await service.mark('o1', 'e1', 'u1', {
      ...done,
      clientMarkId: K1,
    });
    const retry = await service.mark('o1', 'e1', 'u1', {
      ...done,
      clientMarkId: K1,
    });
    expect(first.verdict).toBe('ok');
    expect(retry).toMatchObject({ verdict: 'ok', replay: true });
    expect(db.tables.event_day_log).toHaveLength(1);
    expect(db.tables.event_day_marks).toHaveLength(1);
    // A different key after that is a genuine second scan.
    expect(
      (await service.mark('o1', 'e1', 'u1', { ...done, clientMarkId: K2 }))
        .verdict,
    ).toBe('already');
  });

  it('a concurrent retry of the same key does not duplicate either', async () => {
    const db = new FakeDb();
    const { service } = setup(db);
    const r = await Promise.all(
      [1, 2, 3].map(() =>
        service.mark('o1', 'e1', 'u1', { ...done, clientMarkId: K1 }),
      ),
    );
    expect(db.tables.event_day_log).toHaveLength(1);
    expect(r.filter((x) => x.verdict === 'ok')).toHaveLength(3);
  });

  it('falls back when the function is missing, logging once and not probing again at once', async () => {
    const db = new FakeDb();
    db.rpcMissing = true;
    const { service } = setup(db);
    const warn = jest
      .spyOn(service['logger'], 'warn')
      .mockImplementation(() => undefined);
    await service.mark('o1', 'e1', 'u1', done);
    await service.mark('o1', 'e1', 'u1', { ...done, item: 'kit' });
    expect(db.rpcCalls).toBe(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(db.tables.event_day_marks).toHaveLength(2);
    warn.mockRestore();
  });

  it('check-in is applied on a replay, so a half-finished first attempt is repaired', async () => {
    const { service, update } = setup();
    const dto = { ...done, item: 'checkin', clientMarkId: K1 };
    await service.mark('o1', 'e1', 'u1', dto);
    await service.mark('o1', 'e1', 'u1', dto);
    expect(update).toHaveBeenCalledTimes(2);
  });
});

describe('EventDayService.marks and labels', () => {
  const seed = (db: FakeDb, name = 'Ravi') => {
    db.tables.profiles = [{ id: 'u1', full_name: name }];
    db.tables.event_day_marks = [
      {
        event_id: 'e1',
        ticket_id: T,
        item: 'bib',
        state: 'done',
        at: NOW,
        by_user: 'u1',
      },
    ];
  };

  it('lists marks changed after `since` with a server time', async () => {
    const db = new FakeDb();
    seed(db);
    const res = await setup(db).service.marks('o1', 'e1', {
      since: '2026-12-16T04:00:00Z',
      limit: 10,
    });
    expect(res.meta).toEqual({ total: 1, page: 1, limit: 10, totalPages: 1 });
    expect(res.data[0].by_label).toBe('Ravi');
    expect(typeof res.server_time).toBe('string');
  });

  it('never uses an email as a label', async () => {
    const db = new FakeDb();
    seed(db, 'a@b.com');
    const res = await setup(db).service.marks('o1', 'e1', {});
    expect(res.data[0].by_label).toBe('Volunteer');
  });
});

describe('EventDayService.people (paging beyond 4,000)', () => {
  const uuid = (n: number) =>
    `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const seed = (n: number, organizer = 'o1') => {
    const db = new FakeDb();
    db.tables.tickets = Array.from({ length: n }, (_, i) => ({
      id: uuid(i + 1),
      event_id: 'e1',
      attendee_name: `Runner ${i + 1}`,
      attendee_phone: `98${String(i).padStart(8, '0')}`,
      bib_number: String(1000 + i),
      status: 'confirmed',
      price_inr: 100,
      discount_inr: 0,
      created_at: NOW,
      event_categories: { label: '10K' },
      events: { event_name: 'Pune 10K', organizer_id: organizer },
    }));
    return db;
  };

  it('walks every page of a 6,000-entry event by cursor, once each', async () => {
    const { service } = setup(seed(6000));
    const ids = new Set<string>();
    let cursor: string | undefined;
    let pages = 0;
    let total: number | undefined;
    do {
      const res = await service.people('o1', 'e1', { cursor, limit: 500 });
      if (!cursor) total = res.total;
      else expect(res.total).toBeUndefined();
      res.data.forEach((p) => ids.add(p.id));
      cursor = res.next_cursor ?? undefined;
      pages += 1;
    } while (cursor);
    expect(total).toBe(6000);
    expect(ids.size).toBe(6000);
    expect(pages).toBe(12);
  });

  it('last page has a null cursor; an exact multiple does not loop', async () => {
    const { service } = setup(seed(1000));
    const first = await service.people('o1', 'e1', { limit: 500 });
    const second = await service.people('o1', 'e1', {
      cursor: first.next_cursor!,
      limit: 500,
    });
    expect(second.data).toHaveLength(500);
    expect(second.next_cursor).toBeNull();
  });

  it('searches by name, bib and phone on the server', async () => {
    const { service } = setup(seed(50));
    expect(
      (await service.people('o1', 'e1', { q: 'Runner 7' })).data.map(
        (p) => p.name,
      ),
    ).toEqual(['Runner 7']);
    expect((await service.people('o1', 'e1', { q: '1012' })).data).toHaveLength(
      1,
    );
    expect(
      (await service.people('o1', 'e1', { q: '9800000003' })).data,
    ).toHaveLength(1);
  });

  it("does not return another organiser's event", async () => {
    const { service } = setup(seed(5));
    await expect(service.people('o2', 'e1', {})).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
