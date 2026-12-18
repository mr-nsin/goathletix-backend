import type { SupabaseService } from '../supabase.service';
import {
  checkSchema,
  enforceSchema,
  REQUIRED_SCHEMA,
  schemaMissingMessage,
  type ExpectedSchema,
} from './schema-check';

const EXPECTED: ExpectedSchema = {
  tables: {
    event_day_marks: ['id', 'state'],
    events: ['id', 'schedule_items'],
  },
  functions: ['mark_event_day'],
};

function openApi(parts: {
  tables: Record<string, string[]>;
  functions: string[];
}) {
  return {
    definitions: Object.fromEntries(
      Object.entries(parts.tables).map(([t, cols]) => [
        t,
        { properties: Object.fromEntries(cols.map((c) => [c, {}])) },
      ]),
    ),
    paths: Object.fromEntries(parts.functions.map((f) => [`/rpc/${f}`, {}])),
  };
}

function clientWith(
  selectError?: (table: string, columns: string) => { code: string } | null,
) {
  return {
    client: {
      rest: {
        url: 'https://db.example.test/rest/v1',
        headers: new Headers({ apikey: 'k', Authorization: 'Bearer k' }),
      },
      from: (table: string) => ({
        select: (columns: string) => ({
          limit: () =>
            Promise.resolve({ error: selectError?.(table, columns) ?? null }),
        }),
      }),
    },
  } as unknown as SupabaseService;
}

const respond = (body: unknown, ok = true) =>
  jest.fn().mockResolvedValue({ ok, json: () => Promise.resolve(body) });

describe('checkSchema via the OpenAPI listing', () => {
  it('reports nothing missing when everything is listed', async () => {
    const fetchImpl = respond(
      openApi({
        tables: {
          event_day_marks: ['id', 'state'],
          events: ['id', 'schedule_items'],
        },
        functions: ['mark_event_day'],
      }),
    );
    const r = await checkSchema(clientWith(), EXPECTED, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(r).toEqual({ missing: [], unverified: [], method: 'openapi' });
    const [url, init] = fetchImpl.mock.calls[0] as [
      string,
      { headers: Record<string, string> },
    ];
    expect(url).toBe('https://db.example.test/rest/v1/');
    expect(init.headers.apikey).toBe('k');
  });

  it('names a missing table, column and function', async () => {
    const r = await checkSchema(clientWith(), EXPECTED, {
      fetchImpl: respond(
        openApi({ tables: { events: ['id'] }, functions: [] }),
      ) as unknown as typeof fetch,
    });
    expect(r.missing.sort()).toEqual([
      'column events.schedule_items',
      'function mark_event_day',
      'table event_day_marks',
    ]);
  });

  it('covers the required list the code depends on', () => {
    expect(REQUIRED_SCHEMA.tables).toHaveProperty('event_day_marks');
    expect(REQUIRED_SCHEMA.tables.event_day_log).toContain('client_mark_id');
    expect(REQUIRED_SCHEMA.tables).toHaveProperty('organizer_invitations');
    expect(REQUIRED_SCHEMA.tables.events).toContain('schedule_items');
    expect(REQUIRED_SCHEMA.tables.event_form_fields).toContain('show_if');
    expect(REQUIRED_SCHEMA.tables.event_settings).toContain(
      'event_day_stations',
    );
    expect(REQUIRED_SCHEMA.tables.organizer_members).toContain('event_ids');
    expect(REQUIRED_SCHEMA.functions).toEqual(
      expect.arrayContaining([
        'confirm_order_tickets',
        'release_expired_reservations',
        'mark_event_day',
      ]),
    );
  });
});

describe('checkSchema falling back to selects', () => {
  const noListing = (() =>
    Promise.reject(new Error('offline'))) as unknown as typeof fetch;

  it('finds a missing table from the PostgREST error code', async () => {
    const r = await checkSchema(
      clientWith((t) =>
        t === 'event_day_marks' ? { code: 'PGRST205' } : null,
      ),
      EXPECTED,
      { fetchImpl: noListing },
    );
    expect(r.method).toBe('select');
    expect(r.missing).toEqual(['table event_day_marks']);
    expect(r.unverified).toEqual(['function mark_event_day']);
  });

  it('finds which column is missing', async () => {
    const r = await checkSchema(
      clientWith((t, c) =>
        t === 'events' && c.includes('schedule_items')
          ? { code: '42703' }
          : null,
      ),
      EXPECTED,
      { fetchImpl: noListing },
    );
    expect(r.missing).toEqual(['column events.schedule_items']);
  });

  it('does not call an unreachable database missing', async () => {
    const r = await checkSchema(
      clientWith(() => ({ code: '' })),
      EXPECTED,
      {
        fetchImpl: noListing,
      },
    );
    expect(r.missing).toEqual([]);
    expect(r.unverified).toContain('table events');
  });

  it('uses the select probe when the listing answers an error status', async () => {
    const r = await checkSchema(clientWith(), EXPECTED, {
      fetchImpl: respond({}, false) as unknown as typeof fetch,
    });
    expect(r.method).toBe('select');
  });
});

describe('enforceSchema', () => {
  const missingFetch = respond(
    openApi({ tables: { events: ['id'] }, functions: [] }),
  ) as unknown as typeof fetch;
  const okFetch = respond(
    openApi({
      tables: {
        event_day_marks: ['id', 'state'],
        events: ['id', 'schedule_items'],
      },
      functions: ['mark_event_day'],
    }),
  ) as unknown as typeof fetch;

  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  it('refuses to boot in production and lists every missing item', async () => {
    const run = enforceSchema(
      clientWith(),
      { NODE_ENV: 'production' },
      EXPECTED,
      {
        fetchImpl: missingFetch,
      },
    );
    await expect(run).rejects.toThrow(/table event_day_marks/);
    await expect(
      enforceSchema(clientWith(), { NODE_ENV: 'production' }, EXPECTED, {
        fetchImpl: missingFetch,
      }),
    ).rejects.toThrow(/column events\.schedule_items.*function mark_event_day/);
  });

  it('only logs one warning line outside production', async () => {
    await expect(
      enforceSchema(clientWith(), { NODE_ENV: 'development' }, EXPECTED, {
        fetchImpl: missingFetch,
      }),
    ).resolves.toHaveProperty('missing');
    expect(console.warn).toHaveBeenCalledTimes(1);
    const calls = (console.warn as jest.Mock<void, [string]>).mock.calls;
    const line = JSON.parse(calls[0][0]) as Record<string, unknown>;
    expect(line.level).toBe('warn');
    expect(line.missing).toContain('table event_day_marks');
  });

  it('skips with SCHEMA_CHECK=off, even in production', async () => {
    const fetchImpl = jest.fn();
    await expect(
      enforceSchema(
        clientWith(),
        { NODE_ENV: 'production', SCHEMA_CHECK: 'off' },
        EXPECTED,
        { fetchImpl: fetchImpl as unknown as typeof fetch },
      ),
    ).resolves.toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('passes quietly in production when nothing is missing', async () => {
    await expect(
      enforceSchema(clientWith(), { NODE_ENV: 'production' }, EXPECTED, {
        fetchImpl: okFetch,
      }),
    ).resolves.toMatchObject({ missing: [] });
    expect(console.warn).not.toHaveBeenCalled();
  });

  it('does not stop a production boot when the check could not run', async () => {
    const down = (() =>
      Promise.reject(new Error('offline'))) as unknown as typeof fetch;
    await expect(
      enforceSchema(
        clientWith(() => ({ code: '' })),
        { NODE_ENV: 'production' },
        EXPECTED,
        {
          fetchImpl: down,
        },
      ),
    ).resolves.toMatchObject({ missing: [] });
  });

  it('writes a plain message', () => {
    expect(schemaMissingMessage(['table a', 'column b.c'])).toContain(
      'Missing: table a, column b.c',
    );
  });
});
