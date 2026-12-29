import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { SupabaseService } from '../../supabase.service';
import { csvCell, parseEntry, toCsv } from './participants-admin.logic';
import { ParticipantsAdminService } from './participants-admin.service';

type Result = { data: unknown; error: unknown };

const CAT = '11111111-1111-4111-8111-111111111111';
const EV = '22222222-2222-4222-8222-222222222222';

/** from() answers by table name; rpc and updates are recorded. */
function mock(
  tables: Record<string, Result[]>,
  rpcResult: Result = {
    data: {
      order_id: 'ord',
      order_number: 'GA-1',
      tickets: [{ id: 't1', ticket_number: 'GA-1-1' }],
    },
    error: null,
  },
) {
  const rpcs: unknown[] = [];
  const updates: Array<{ table: string; value: unknown }> = [];
  const from = (table: string) => {
    const result = tables[table]?.shift() ?? { data: null, error: null };
    const b: Record<string, unknown> = {
      then: (done: (r: Result) => unknown) =>
        Promise.resolve(result).then(done),
    };
    for (const m of [
      'select',
      'insert',
      'update',
      'eq',
      'order',
      'range',
      'not',
      'maybeSingle',
    ])
      b[m] = (...args: unknown[]) => {
        if (m === 'update') updates.push({ table, value: args[0] });
        return b;
      };
    return b;
  };
  const rpc = (_n: string, args: unknown) => {
    rpcs.push(args);
    return Promise.resolve(rpcResult);
  };
  return {
    supabase: { client: { from, rpc } } as unknown as SupabaseService,
    rpcs,
    updates,
  };
}

const ok = (data: unknown): Result => ({ data, error: null });
const setup = (
  settings: Record<string, boolean> | null,
  extra: Record<string, Result[]> = {},
) =>
  mock({
    events: [ok({ id: EV })],
    event_settings: [ok(settings)],
    event_categories: [
      ok([{ id: CAT, label: '10K', capacity: 2, slots_taken: 0 }]),
    ],
    event_divisions: [ok([])],
    participants: [ok([])],
    ...extra,
  });

const person = { fullName: 'Asha Rao', email: 'asha@x.com' };

describe('csv', () => {
  it('prefixes formula cells and quotes specials', () => {
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvCell('+1')).toBe("'+1");
    expect(csvCell('-2')).toBe("'-2");
    expect(csvCell('@a')).toBe("'@a");
    expect(csvCell('\tx')).toBe("'\tx");
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell(null)).toBe('');
    expect(toCsv(['a'], [['=1']])).toBe("a\r\n'=1");
  });
});

describe('parseEntry', () => {
  it('reports every field problem with the row number', () => {
    const { errors } = parseEntry(
      { fullName: 'A', email: 'nope', paymentMode: 'cash', amountInr: -1 },
      7,
    );
    expect(errors.every((e) => e.row === 7)).toBe(true);
    expect(errors.map((e) => e.field)).toEqual(
      expect.arrayContaining([
        'fullName',
        'email',
        'ticketId',
        'paymentMode',
        'amountInr',
      ]),
    );
  });
});

describe('ParticipantsAdminService', () => {
  const dto = (over = {}) => ({
    person,
    ticketId: CAT,
    paymentMode: 'offline_paid' as const,
    amountInr: 500,
    ...over,
  });

  it('404s an event of another organiser', async () => {
    const { supabase } = mock({ events: [ok(null)] });
    await expect(
      new ParticipantsAdminService(supabase).addManual('o', EV, 'u', dto()),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('refuses a manual add when offline registration is off', async () => {
    const { supabase, rpcs } = setup({
      allow_offline_registration: false,
      allow_bulk_upload: true,
    });
    await expect(
      new ParticipantsAdminService(supabase).addManual('o', EV, 'u', dto()),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(rpcs).toHaveLength(0);
  });

  it('marks money received only for offline_paid', async () => {
    const paid = setup({
      allow_offline_registration: true,
      allow_bulk_upload: false,
    });
    await new ParticipantsAdminService(paid.supabase).addManual(
      'o',
      EV,
      'u',
      dto(),
    );
    expect(paid.updates.some((u) => u.table === 'orders')).toBe(true);

    const pending = setup({
      allow_offline_registration: true,
      allow_bulk_upload: false,
    });
    const out = await new ParticipantsAdminService(pending.supabase).addManual(
      'o',
      EV,
      'u',
      dto({ paymentMode: 'pending' }),
    );
    expect(out.status).toBe('reserved');
    expect(pending.updates.some((u) => u.table === 'orders')).toBe(false);
  });

  it('refuses a duplicate email on the event', async () => {
    const { supabase, rpcs } = setup(null, {
      participants: [ok([{ email: 'ASHA@x.com', phone: null }])],
    });
    await expect(
      new ParticipantsAdminService(supabase).addManual('o', EV, 'u', dto()),
    ).rejects.toMatchObject({ status: 409 });
    expect(rpcs).toHaveLength(0);
  });

  it('refuses bulk import when the flag is off', async () => {
    const { supabase } = setup({
      allow_offline_registration: true,
      allow_bulk_upload: false,
    });
    await expect(
      new ParticipantsAdminService(supabase).importRows('o', EV, 'u', {
        rows: [{}],
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  const rows = [
    {
      fullName: 'Good One',
      email: 'g@x.com',
      ticketId: CAT,
      paymentMode: 'pending',
    },
    { fullName: 'B', email: 'bad', ticketId: CAT },
    {
      fullName: 'Dup Two',
      email: 'G@x.com',
      ticketId: CAT,
      paymentMode: 'pending',
    },
  ];
  const bulk = { allow_offline_registration: true, allow_bulk_upload: true };

  it('all-or-nothing commits nothing and returns per-row errors', async () => {
    const { supabase, rpcs } = setup(bulk);
    const err: unknown = await new ParticipantsAdminService(supabase)
      .importRows('o', EV, 'u', { rows, allOrNothing: true })
      .catch((e: unknown) => e);
    const body = err as {
      status: number;
      response: {
        committed: number;
        errors: Array<{ row: number; field: string }>;
      };
    };
    expect(body.status).toBe(422);
    expect(body.response.committed).toBe(0);
    expect(body.response.errors).toEqual(
      expect.arrayContaining([
        { row: 2, field: 'fullName', message: expect.any(String) as string },
        { row: 3, field: 'email', message: expect.any(String) as string },
      ]),
    );
    expect(rpcs).toHaveLength(0);
  });

  it('without allOrNothing commits the good rows and reports the rest', async () => {
    const { supabase, rpcs } = setup(bulk);
    const out = await new ParticipantsAdminService(supabase).importRows(
      'o',
      EV,
      'u',
      { rows },
    );
    expect(out.created).toBe(1);
    expect(rpcs).toHaveLength(1);
    expect([...new Set(out.errors.map((e) => e.row))]).toEqual([2, 3]);
  });

  it('exports formula-safe CSV and audits it', async () => {
    const { supabase } = mock({
      events: [ok({ id: EV })],
      tickets: [
        ok([
          {
            ticket_number: 'GA-1-1',
            bib_number: null,
            status: 'confirmed',
            price_inr: 0,
            discount_inr: 0,
            team_name: null,
            checked_in_at: null,
            created_at: 't',
            event_categories: { label: '10K' },
            event_divisions: null,
            participants: {
              full_name: '=cmd|x',
              email: 'a@x.com',
              phone: null,
              gender: null,
              birth_date: null,
            },
          },
        ]),
      ],
    });
    const csv = await new ParticipantsAdminService(supabase).exportCsv(
      'o',
      EV,
      'u',
    );
    const lines = csv.split('\r\n');
    expect(lines[0].startsWith('ticket_number,bib,name')).toBe(true);
    expect(lines[1]).toContain("'=cmd|x");
  });
});
