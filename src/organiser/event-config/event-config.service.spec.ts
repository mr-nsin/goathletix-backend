import {
  BadRequestException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { SupabaseService } from '../../supabase.service';
import { EventConfigService } from './event-config.service';
import {
  DivisionsDto,
  FeesDto,
  FormDto,
  LandingDto,
  NumberSchemeDto,
  SettingsDto,
  SurveyDto,
  TabsDto,
  TicketDesignDto,
} from './dto/event-config.dto';
import { sanitiseTabBody } from './sanitise';

const ORG = '11111111-1111-4111-8111-111111111111';
const EVT = '22222222-2222-4222-8222-222222222222';
const USER = '33333333-3333-4333-8333-333333333333';
const DIV = '44444444-4444-4444-8444-444444444444';

interface Call {
  table: string;
  ops: [string, unknown[]][];
}

/** Chainable, awaitable fake of the supabase-js query builder. */
function makeSupabase(
  results: (table: string, ops: [string, unknown[]][]) => unknown,
) {
  const calls: Call[] = [];
  const client = {
    from(table: string) {
      const call: Call = { table, ops: [] };
      calls.push(call);
      const builder: unknown = new Proxy(
        {},
        {
          get(_t, prop: string) {
            if (prop === 'then') {
              return (resolve: (v: unknown) => void) =>
                resolve(results(table, call.ops));
            }
            return (...args: unknown[]) => {
              call.ops.push([prop, args]);
              return builder;
            };
          },
        },
      );
      return builder;
    },
  };
  return { service: { client } as unknown as SupabaseService, calls };
}

const owned = (table: string, ops: [string, unknown[]][]) => {
  if (table === 'events') return { data: { id: EVT }, error: null };
  if (ops.some(([op]) => op === 'insert' || op === 'upsert')) {
    const arg = ops.find(([op]) => op === 'insert' || op === 'upsert')![1][0];
    const rows = (Array.isArray(arg) ? arg : [arg]).map((r, i) => ({
      id: `id-${i}`,
      ...(r as object),
    }));
    return {
      data: Array.isArray(arg) ? rows : rows[0],
      error: null,
    };
  }
  return { data: [], error: null };
};

const notOwned = (table: string) =>
  table === 'events' ? { data: null, error: null } : { data: [], error: null };

function build(results = owned) {
  const { service, calls } = makeSupabase(results);
  return { svc: new EventConfigService(service), calls };
}

const dtoOf = <T extends object>(cls: new () => T, plain: object) =>
  plainToInstance(cls, plain);
const errorsOf = async (cls: new () => object, plain: object) =>
  (await validate(plainToInstance(cls, plain), { whitelist: true })).length;

describe('EventConfigService ownership', () => {
  it('returns 404 for every method when the event is not the organiser s', async () => {
    const { svc, calls } = build(notOwned);
    const attempts = [
      () => svc.getLandingResults(ORG, EVT),
      svc.getSettings(ORG, EVT),
      svc.putSettings(ORG, EVT, USER, dtoOf(SettingsDto, {})),
      svc.getFeedback(ORG, EVT),
      svc.getLanding(ORG, EVT),
      svc.putLanding(ORG, EVT, USER, dtoOf(LandingDto, {})),
      svc.getFees(ORG, EVT),
      svc.putFees(ORG, EVT, USER, dtoOf(FeesDto, { items: [] })),
      svc.getTabs(ORG, EVT),
      svc.putTabs(ORG, EVT, USER, dtoOf(TabsDto, { tabs: [] })),
      svc.getSurvey(ORG, EVT, 'pre'),
      svc.putSurvey(
        ORG,
        EVT,
        USER,
        'pre',
        dtoOf(SurveyDto, { isEnabled: true, questions: [] }),
      ),
      svc.getDivisions(ORG, EVT),
      svc.putDivisions(ORG, EVT, USER, dtoOf(DivisionsDto, { divisions: [] })),
      svc.getTicketDesign(ORG, EVT),
      svc.putTicketDesign(ORG, EVT, USER, dtoOf(TicketDesignDto, {})),
      svc.getNumberScheme(ORG, EVT),
      svc.putNumberScheme(ORG, EVT, USER, dtoOf(NumberSchemeDto, {})),
      svc.getForm(ORG, EVT),
      svc.putForm(ORG, EVT, USER, dtoOf(FormDto, { fields: [] })),
    ];
    for (const attempt of attempts) {
      await expect(attempt).rejects.toBeInstanceOf(NotFoundException);
    }
    // Only the ownership lookup ran: nothing else was queried or written.
    expect(calls.every((c) => c.table === 'events')).toBe(true);
    const eventCall = calls[0];
    expect(eventCall.ops).toContainEqual(['eq', ['organizer_id', ORG]]);
  });
});

describe('settings', () => {
  it('returns defaults when no row exists', async () => {
    const { svc } = build((t) =>
      t === 'events'
        ? { data: { id: EVT }, error: null }
        : { data: null, error: null },
    );
    const row = await svc.getSettings(ORG, EVT);
    expect(row.registration_open).toBe(true);
    expect(row.cancellation_rules).toEqual([]);
  });

  it('upserts snake_case columns, maps rules, and audits', async () => {
    const { svc, calls } = build();
    await svc.putSettings(
      ORG,
      EVT,
      USER,
      dtoOf(SettingsDto, {
        allowCancellation: true,
        editLockedAt: '2027-01-01T00:00:00Z',
        cancellationRules: [
          { daysBefore: 14, refundPct: 100 },
          { daysBefore: 7, refundPct: 50 },
        ],
      }),
    );
    const upsert = calls
      .find((c) => c.table === 'event_settings')!
      .ops.find(([op]) => op === 'upsert')!;
    expect(upsert[1][0]).toMatchObject({
      event_id: EVT,
      allow_cancellation: true,
      cancellation_rules: [
        { days_before: 14, refund_pct: 100 },
        { days_before: 7, refund_pct: 50 },
      ],
    });
    expect(calls.some((c) => c.table === 'organizer_audit_log')).toBe(true);
  });

  it('rejects rules that are not descending', async () => {
    const { svc } = build();
    await expect(
      svc.putSettings(
        ORG,
        EVT,
        USER,
        dtoOf(SettingsDto, {
          cancellationRules: [
            { daysBefore: 7, refundPct: 50 },
            { daysBefore: 14, refundPct: 100 },
          ],
        }),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('dto rejects refundPct above 100 and non-boolean flags', async () => {
    expect(
      await errorsOf(SettingsDto, {
        cancellationRules: [{ daysBefore: 3, refundPct: 101 }],
      }),
    ).toBeGreaterThan(0);
    expect(await errorsOf(SettingsDto, { notifySms: 'yes' })).toBeGreaterThan(
      0,
    );
    expect(await errorsOf(SettingsDto, { notifySms: true })).toBe(0);
  });
});

describe('fees', () => {
  it('upserts then prunes only this event s other rows', async () => {
    const { svc, calls } = build();
    const out = await svc.putFees(
      ORG,
      EVT,
      USER,
      dtoOf(FeesDto, {
        items: [{ kind: 'addon', name: ' Hoodie ', amountInr: 500 }],
      }),
    );
    expect(out).toHaveLength(1);
    const fee = calls.filter((c) => c.table === 'event_fee_items');
    expect(fee[0].ops[0][0]).toBe('upsert');
    const del = fee[1].ops;
    expect(del).toContainEqual(['eq', ['event_id', EVT]]);
    expect(del).toContainEqual(['not', ['id', 'in', '(id-0)']]);
  });

  it('rejects duplicate names and bad dto values', async () => {
    const { svc } = build();
    const item = { kind: 'addon', name: 'Hoodie', amountInr: 1 };
    await expect(
      svc.putFees(ORG, EVT, USER, dtoOf(FeesDto, { items: [item, item] })),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(
      await errorsOf(FeesDto, {
        items: [{ kind: 'tax', name: 'x', amountInr: -1 }],
      }),
    ).toBeGreaterThan(0);
  });
});

describe('tabs and sanitiser', () => {
  it('sanitises bodies and deletes only by event_id', async () => {
    const { svc, calls } = build();
    await svc.putTabs(
      ORG,
      EVT,
      USER,
      dtoOf(TabsDto, {
        tabs: [{ title: 'Rules', body: 'Hi<script>alert(1)</script><b>x</b>' }],
      }),
    );
    const tab = calls.filter((c) => c.table === 'event_custom_tabs');
    expect(tab[0].ops).toEqual([
      ['delete', []],
      ['eq', ['event_id', EVT]],
    ]);
    const inserted = tab[1].ops[0][1][0] as { body: string }[];
    expect(inserted[0].body).toBe('Hi<b>x</b>');
  });

  it('strips attributes, disallowed tags and script schemes', () => {
    expect(sanitiseTabBody('<p onclick="x()">a</p>')).toBe('<p>a</p>');
    expect(sanitiseTabBody('<img src=x onerror=alert(1)>t')).toBe('t');
    expect(sanitiseTabBody('<iframe src="//e"></iframe>ok')).toBe('ok');
    expect(sanitiseTabBody('[a](javascript:alert(1))')).toBe('[a]()');
    expect(sanitiseTabBody('1 < 2')).toBe('1 &lt; 2');
  });

  it('dto rejects an oversize body', async () => {
    expect(
      await errorsOf(TabsDto, {
        tabs: [{ title: 't', body: 'x'.repeat(20001) }],
      }),
    ).toBeGreaterThan(0);
  });
});

describe('surveys', () => {
  it('upserts on event_id,phase', async () => {
    const { svc, calls } = build();
    await svc.putSurvey(
      ORG,
      EVT,
      USER,
      'post',
      dtoOf(SurveyDto, { isEnabled: true, questions: ['How was it?'] }),
    );
    const up = calls
      .find((c) => c.table === 'event_surveys')!
      .ops.find(([op]) => op === 'upsert')!;
    expect(up[1][1]).toEqual({ onConflict: 'event_id,phase' });
  });

  it('rejects blank questions and bad dto', async () => {
    const { svc } = build();
    await expect(
      svc.putSurvey(
        ORG,
        EVT,
        USER,
        'pre',
        dtoOf(SurveyDto, { isEnabled: true, questions: ['  '] }),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(await errorsOf(SurveyDto, { questions: [] })).toBeGreaterThan(0);
  });
});

describe('divisions', () => {
  it('saves rows with defaults', async () => {
    const { svc, calls } = build();
    await svc.putDivisions(
      ORG,
      EVT,
      USER,
      dtoOf(DivisionsDto, {
        divisions: [{ name: 'U12', maxAge: 11, isMinor: true }],
      }),
    );
    const up = calls
      .find((c) => c.table === 'event_divisions')!
      .ops.find(([op]) => op === 'upsert')!;
    expect((up[1][0] as object[])[0]).toMatchObject({
      name: 'U12',
      gender: 'open',
      min_age: null,
      max_age: 11,
      is_minor: true,
    });
  });

  it('rejects maxAge < minAge, duplicate names, bad gender', async () => {
    const { svc } = build();
    await expect(
      svc.putDivisions(
        ORG,
        EVT,
        USER,
        dtoOf(DivisionsDto, {
          divisions: [{ name: 'A', minAge: 20, maxAge: 10 }],
        }),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      svc.putDivisions(
        ORG,
        EVT,
        USER,
        dtoOf(DivisionsDto, { divisions: [{ name: 'A' }, { name: 'A' }] }),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(
      await errorsOf(DivisionsDto, { divisions: [{ name: 'A', gender: 'x' }] }),
    ).toBeGreaterThan(0);
  });
});

describe('ticket design and number scheme', () => {
  it('maps design columns', async () => {
    const { svc, calls } = build();
    await svc.putTicketDesign(
      ORG,
      EVT,
      USER,
      dtoOf(TicketDesignDto, {
        accent: '#112233',
        showQr: false,
        logoPath: null,
      }),
    );
    const up = calls
      .find((c) => c.table === 'event_ticket_designs')!
      .ops.find(([op]) => op === 'upsert')!;
    expect(up[1][0]).toEqual({
      event_id: EVT,
      accent: '#112233',
      show_qr: false,
      logo_path: null,
    });
  });

  it('dto rejects bad colour, theme and field names', async () => {
    expect(await errorsOf(TicketDesignDto, { accent: 'red' })).toBeGreaterThan(
      0,
    );
    expect(await errorsOf(TicketDesignDto, { theme: 'neon' })).toBeGreaterThan(
      0,
    );
    expect(
      await errorsOf(TicketDesignDto, { fields: ['ssn'] }),
    ).toBeGreaterThan(0);
  });

  it('rejects overlapping ranges and unknown divisions', async () => {
    const { svc } = build();
    await expect(
      svc.putNumberScheme(
        ORG,
        EVT,
        USER,
        dtoOf(NumberSchemeDto, {
          ranges: [
            { divisionId: DIV, start: 1, end: 50 },
            { divisionId: DIV, start: 50, end: 99 },
          ],
        }),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    // division lookup returns [] in the default fake, so the id is unknown
    await expect(
      svc.putNumberScheme(
        ORG,
        EVT,
        USER,
        dtoOf(NumberSchemeDto, {
          ranges: [{ divisionId: DIV, start: 1, end: 9 }],
        }),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('saves a scheme with known divisions', async () => {
    const { svc, calls } = build((t, ops) => {
      if (t === 'events') return { data: { id: EVT }, error: null };
      if (t === 'event_divisions') return { data: [{ id: DIV }], error: null };
      return owned(t, ops);
    });
    await svc.putNumberScheme(
      ORG,
      EVT,
      USER,
      dtoOf(NumberSchemeDto, {
        enabled: true,
        prefix: 'GA',
        padDigits: 4,
        ranges: [{ divisionId: DIV, start: 1, end: 99 }],
      }),
    );
    const up = calls
      .find((c) => c.table === 'event_number_schemes')!
      .ops.find(([op]) => op === 'upsert')!;
    expect(up[1][0]).toMatchObject({
      enabled: true,
      prefix: 'GA',
      pad_digits: 4,
      ranges: [{ division_id: DIV, start: 1, end: 99 }],
    });
  });

  it('dto rejects a long prefix and padDigits above 6', async () => {
    expect(
      await errorsOf(NumberSchemeDto, { prefix: 'ABCDE' }),
    ).toBeGreaterThan(0);
    expect(await errorsOf(NumberSchemeDto, { padDigits: 7 })).toBeGreaterThan(
      0,
    );
  });
});

const missingColumn = { code: '42703', message: 'column does not exist' };

describe('pending columns (event_form_fields.sql)', () => {
  /** First write names a missing column; the retry succeeds. */
  const retrying = (table: string) => {
    let writes = 0;
    return (t: string, ops: [string, unknown[]][]) => {
      if (t === table && ops.some(([op]) => op === 'upsert')) {
        writes += 1;
        if (writes === 1) return { data: null, error: missingColumn };
        const arg = ops.find(([op]) => op === 'upsert')![1][0];
        const rows = (Array.isArray(arg) ? arg : [arg]) as object[];
        return {
          data: Array.isArray(arg)
            ? rows.map((r, i) => ({ id: `id-${i}`, ...r }))
            : { id: 'id-0', ...rows[0] },
          error: null,
        };
      }
      return owned(t, ops);
    };
  };
  const upserts = (calls: Call[], table: string) =>
    calls
      .filter((c) => c.table === table)
      .flatMap((c) => c.ops.filter(([op]) => op === 'upsert'))
      .map(([, args]) => args[0]);

  it('saves event-day stations as event_day_stations', async () => {
    const { svc, calls } = build();
    await svc.putSettings(
      ORG,
      EVT,
      USER,
      dtoOf(SettingsDto, { eventDayStations: ['checkin', 'kit'] }),
    );
    expect(upserts(calls, 'event_settings')[0]).toMatchObject({
      event_id: EVT,
      event_day_stations: ['checkin', 'kit'],
    });
  });

  it('retries the settings without the station column, so the rest is kept', async () => {
    const { svc, calls } = build(retrying('event_settings'));
    const saved = await svc.putSettings(
      ORG,
      EVT,
      USER,
      dtoOf(SettingsDto, {
        showRemaining: true,
        eventDayStations: ['checkin'],
      }),
    );
    const writes = upserts(calls, 'event_settings');
    expect(writes).toHaveLength(2);
    expect(writes[1]).toEqual({ event_id: EVT, show_remaining: true });
    expect(saved).not.toHaveProperty('event_day_stations');
  });

  it('does not retry a settings write that sent no pending column', async () => {
    const { svc, calls } = build(retrying('event_settings'));
    await expect(
      svc.putSettings(
        ORG,
        EVT,
        USER,
        dtoOf(SettingsDto, { showRemaining: true }),
      ),
    ).rejects.toThrow();
    expect(upserts(calls, 'event_settings')).toHaveLength(1);
  });

  it('validates station slugs', async () => {
    expect(
      await errorsOf(SettingsDto, { eventDayStations: ['checkin', 'kit'] }),
    ).toBe(0);
    expect(
      await errorsOf(SettingsDto, { eventDayStations: ['Bad Slug'] }),
    ).toBeGreaterThan(0);
    expect(
      await errorsOf(SettingsDto, { eventDayStations: ['kit', 'kit'] }),
    ).toBeGreaterThan(0);
  });

  const q = (fieldKey: string, extra: object = {}) => ({
    fieldKey,
    label: fieldKey,
    fieldType: 'text',
    ...extra,
  });

  it('stores a show-if rule on the question, and null when there is none', async () => {
    const { svc, calls } = build();
    await svc.putForm(
      ORG,
      EVT,
      USER,
      dtoOf(FormDto, {
        fields: [
          q('level'),
          q('partner', {
            showIf: { fieldKey: 'level', op: 'is', value: 'Doubles' },
          }),
        ],
      }),
    );
    const rows = upserts(calls, 'event_form_fields')[0] as {
      show_if: unknown;
    }[];
    expect(rows[0].show_if).toBeNull();
    expect(rows[1].show_if).toEqual({
      field_key: 'level',
      op: 'is',
      value: 'Doubles',
    });
  });

  it('retries the form without show_if when the column is missing', async () => {
    const { svc, calls } = build(retrying('event_form_fields'));
    const saved = await svc.putForm(
      ORG,
      EVT,
      USER,
      dtoOf(FormDto, {
        fields: [
          q('level'),
          q('partner', {
            showIf: { fieldKey: 'level', op: 'isnot', value: 'Solo' },
          }),
        ],
      }),
    );
    const writes = upserts(calls, 'event_form_fields') as object[][];
    expect(writes).toHaveLength(2);
    expect(writes[1][1]).not.toHaveProperty('show_if');
    expect(writes[1][1]).toHaveProperty('field_key', 'partner');
    expect(saved[1]).not.toHaveProperty('show_if');
  });

  it('refuses a show-if that names itself or a question that is not in the form', async () => {
    const { svc } = build();
    for (const fields of [
      [q('a', { showIf: { fieldKey: 'a', op: 'is', value: 'x' } })],
      [q('a', { showIf: { fieldKey: 'zzz', op: 'is', value: 'x' } })],
    ]) {
      await expect(
        svc.putForm(ORG, EVT, USER, dtoOf(FormDto, { fields })),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
  });
});

describe('form', () => {
  const field = (extra: object = {}) => ({
    fieldKey: 'dob',
    label: 'Date of birth',
    fieldType: 'date',
    ...extra,
  });

  it('saves ordered fields', async () => {
    const { svc, calls } = build();
    await svc.putForm(
      ORG,
      EVT,
      USER,
      dtoOf(FormDto, {
        fields: [
          field({ semantic: 'dob' }),
          field({
            fieldKey: 'team',
            fieldType: 'textarea',
            semantic: 'roster',
            maxItems: 5,
          }),
        ],
      }),
    );
    const up = calls
      .find((c) => c.table === 'event_form_fields')!
      .ops.find(([op]) => op === 'upsert')!;
    const rows = up[1][0] as { sort_order: number; max_items: number | null }[];
    expect(rows.map((r) => r.sort_order)).toEqual([0, 1]);
    expect(rows[1].max_items).toBe(5);
  });

  it('keeps the key when a question is renamed, and saves every type exactly', async () => {
    const { svc, calls } = build();
    await svc.putForm(
      ORG,
      EVT,
      USER,
      dtoOf(FormDto, {
        fields: [
          field({
            fieldKey: 'age',
            label: 'Your age (renamed)',
            fieldType: 'number',
            options: ['min=5', 'max=90'],
          }),
          field({ fieldKey: 'mobile', label: 'Mobile', fieldType: 'phone' }),
          field({
            fieldKey: 'blood',
            label: 'Blood group',
            fieldType: 'blood_group',
          }),
          field({ fieldKey: 'born', label: 'Born', fieldType: 'date' }),
        ],
      }),
    );
    const up = calls
      .find((c) => c.table === 'event_form_fields')!
      .ops.find(([op]) => op === 'upsert')!;
    const rows = up[1][0] as {
      field_key: string;
      label: string;
      field_type: string;
      options: string[] | null;
    }[];
    expect(rows.map((r) => [r.field_key, r.field_type])).toEqual([
      ['age', 'number'],
      ['mobile', 'phone'],
      ['blood', 'blood_group'],
      ['born', 'date'],
    ]);
    expect(rows[0].label).toBe('Your age (renamed)');
    expect(rows[0].options).toEqual(['min=5', 'max=90']);
    // the upsert conflicts on (event_id, field_key): same key means the same row, so earlier answers stay attached
    expect(up[1][1]).toMatchObject({ onConflict: 'event_id,field_key' });
  });

  it('refuses free text as a number limit', async () => {
    const { svc } = build();
    await expect(
      svc.putForm(
        ORG,
        EVT,
        USER,
        dtoOf(FormDto, {
          fields: [field({ fieldType: 'number', options: ['lots'] })],
        }),
      ),
    ).rejects.toThrow(/min=N/);
  });

  it('enforces the semantic rules of migration 0038', async () => {
    const { svc } = build();
    const bad = [
      [field({ semantic: 'dob', fieldType: 'text' })],
      [field({ semantic: 'dob', maxItems: 3 })],
      [field({ semantic: 'roster', fieldType: 'textarea' })],
      [field({ semantic: 'roster', fieldType: 'text', maxItems: 3 })],
      [field({ maxItems: 3 })],
      [field(), field()],
    ];
    for (const fields of bad) {
      await expect(
        svc.putForm(ORG, EVT, USER, dtoOf(FormDto, { fields })),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
  });

  it('dto rejects maxItems outside 2-30, bad key and bad type', async () => {
    expect(
      await errorsOf(FormDto, { fields: [field({ maxItems: 31 })] }),
    ).toBeGreaterThan(0);
    expect(
      await errorsOf(FormDto, { fields: [field({ fieldKey: 'Bad Key' })] }),
    ).toBeGreaterThan(0);
    expect(
      await errorsOf(FormDto, { fields: [field({ fieldType: 'video' })] }),
    ).toBeGreaterThan(0);
  });

  it('rejects a category that is not this event s', async () => {
    const { svc } = build();
    await expect(
      svc.putForm(
        ORG,
        EVT,
        USER,
        dtoOf(FormDto, { fields: [field({ categoryId: DIV })] }),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('booking confirmation look', () => {
  it('validates the template and defaults to classic', async () => {
    expect(await errorsOf(SettingsDto, { confirmationTemplate: 'pass' })).toBe(
      0,
    );
    expect(
      await errorsOf(SettingsDto, { confirmationTemplate: 'Neon Glow!' }),
    ).toBeGreaterThan(0);
    const { svc } = build((t) =>
      t === 'events'
        ? { data: { id: EVT }, error: null }
        : { data: null, error: null },
    );
    expect((await svc.getSettings(ORG, EVT)).confirmation_template).toBe(
      'classic',
    );
  });

  it('rejects a style key that is not in the catalogue, and accepts the new ones', async () => {
    const { svc } = build();
    await expect(
      svc.putSettings(
        ORG,
        EVT,
        USER,
        dtoOf(SettingsDto, { confirmationTemplate: 'neon' }),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      svc.putSettings(
        ORG,
        EVT,
        USER,
        dtoOf(SettingsDto, { confirmationTemplate: 'boarding' }),
      ),
    ).resolves.toBeDefined();
  });

  it('uses the database list when confirmation_styles exists (a deactivated style is refused)', async () => {
    const { svc } = build((t, ops) =>
      t === 'confirmation_styles'
        ? {
            data: [
              {
                key: 'classic',
                name: 'Classic',
                description: '',
                sort: 10,
                config: {},
              },
            ],
            error: null,
          }
        : owned(t, ops),
    );
    await expect(
      svc.putSettings(
        ORG,
        EVT,
        USER,
        dtoOf(SettingsDto, { confirmationTemplate: 'stamp' }),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      svc.putSettings(
        ORG,
        EVT,
        USER,
        dtoOf(SettingsDto, { confirmationTemplate: 'classic' }),
      ),
    ).resolves.toBeDefined();
  });

  it('saves the template as confirmation_template', async () => {
    const { svc, calls } = build();
    const saved = await svc.putSettings(
      ORG,
      EVT,
      USER,
      dtoOf(SettingsDto, { confirmationTemplate: 'minimal-tick' }),
    );
    const write = calls
      .filter((c) => c.table === 'event_settings')
      .flatMap((c) => c.ops.filter(([op]) => op === 'upsert'))[0][1][0];
    expect(write).toMatchObject({ confirmation_template: 'minimal-tick' });
    expect(saved.confirmation_template).toBe('minimal-tick');
  });

  it('falls back to classic when the column is not there yet', async () => {
    let writes = 0;
    const { svc, calls } = build((t, ops) => {
      if (t === 'event_settings' && ops.some(([op]) => op === 'upsert')) {
        writes += 1;
        if (writes === 1) return { data: null, error: missingColumn };
        return { data: { event_id: EVT, show_remaining: true }, error: null };
      }
      return owned(t, ops);
    });
    const saved = await svc.putSettings(
      ORG,
      EVT,
      USER,
      dtoOf(SettingsDto, {
        showRemaining: true,
        confirmationTemplate: 'pass',
      }),
    );
    expect(saved.confirmation_template).toBe('classic');
    const w = calls
      .filter((c) => c.table === 'event_settings')
      .flatMap((c) => c.ops.filter(([op]) => op === 'upsert'));
    expect(w).toHaveLength(2);
    expect(w[1][1][0]).toEqual({ event_id: EVT, show_remaining: true });
  });
});

describe('booking feedback summary (organiser)', () => {
  it('summarises ratings without personal details', async () => {
    const rows = [
      {
        rating: 9,
        comment: 'Smooth',
        tags: ['fast'],
        created_at: '2026-12-01T10:00:00Z',
      },
      {
        rating: 3,
        comment: null,
        tags: [],
        created_at: '2026-12-01T09:00:00Z',
      },
    ];
    const { svc } = build((t) =>
      t === 'events'
        ? { data: { id: EVT }, error: null }
        : { data: rows, error: null },
    );
    const out = await svc.getFeedback(ORG, EVT);
    expect(out).toMatchObject({
      count: 2,
      average: 6,
      distribution: [0, 0, 1, 0, 0, 0, 0, 0, 1, 0],
      promoters: 1,
      detractors: 1,
      score: null,
      top_tags: [{ tag: 'fast', count: 1 }],
      available: true,
    });
    expect(out.recent).toEqual([rows[0]]);
    expect(JSON.stringify(out)).not.toMatch(/email|ticket_id|user_id/);
  });

  it('reads as empty, not an error, when the table is not set up', async () => {
    const { svc } = build((t) =>
      t === 'events'
        ? { data: { id: EVT }, error: null }
        : {
            data: null,
            error: { code: '42P01', message: 'relation x does not exist' },
          },
    );
    expect(await svc.getFeedback(ORG, EVT)).toEqual({
      count: 0,
      average: null,
      distribution: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      promoters: 0,
      passives: 0,
      detractors: 0,
      score: null,
      top_tags: [],
      recent: [],
      available: false,
    });
  });
});

describe('landing page (GA-074)', () => {
  const missingColumn = (table: string) =>
    table === 'events'
      ? { data: { id: EVT }, error: null }
      : {
          data: null,
          error: {
            code: '42703',
            message: 'column event_settings.landing does not exist',
          },
        };

  it('answers the Classic draft when nothing is saved', async () => {
    const { svc } = build((t) =>
      t === 'events'
        ? { data: { id: EVT }, error: null }
        : { data: null, error: null },
    );
    const r = await svc.getLanding(ORG, EVT);
    expect(r).toMatchObject({ stored: false, available: true });
    expect(r.landing.template).toBe('classic');
    expect(r.landing.status).toBe('draft');
  });

  it('reads a missing column as Classic, not an error', async () => {
    const { svc } = build(missingColumn);
    const r = await svc.getLanding(ORG, EVT);
    expect(r).toMatchObject({ stored: false, available: false });
  });

  it('normalises a stored value on read', async () => {
    const { svc } = build((t) =>
      t === 'events'
        ? { data: { id: EVT }, error: null }
        : {
            data: {
              landing: { template: 'bold', evil: 1, status: 'published' },
            },
            error: null,
          },
    );
    const r = await svc.getLanding(ORG, EVT);
    expect(r.landing.template).toBe('bold');
    expect(r.landing).not.toHaveProperty('evil');
  });

  it('stores the normalised config and audits it', async () => {
    const { svc, calls } = build();
    const r = await svc.putLanding(
      ORG,
      EVT,
      USER,
      dtoOf(LandingDto, {
        template: 'minimal',
        status: 'published',
        cta: { label: 'x'.repeat(60) },
      }),
    );
    expect(r.landing.cta.label).toHaveLength(24);
    const up = calls.find((c) => c.table === 'event_settings')!;
    const row = up.ops.find(([op]) => op === 'upsert')![1][0] as {
      event_id: string;
      landing: { template: string };
    };
    expect(row.event_id).toBe(EVT);
    expect(row.landing.template).toBe('minimal');
    expect(calls.some((c) => c.table === 'organizer_audit_log')).toBe(true);
  });

  it('rejects non-https footer links and unknown templates, writing nothing', async () => {
    const { svc, calls } = build();
    await expect(
      svc.putLanding(
        ORG,
        EVT,
        USER,
        dtoOf(LandingDto, {
          footer: { links: [{ label: 'a', url: 'http://a.com' }] },
        }),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      svc.putLanding(ORG, EVT, USER, dtoOf(LandingDto, { template: 'nope' })),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(calls.some((c) => c.ops.some(([op]) => op === 'upsert'))).toBe(
      false,
    );
  });

  it('says so when the column is missing instead of pretending to save', async () => {
    const { svc } = build((t, ops) =>
      t === 'events'
        ? { data: { id: EVT }, error: null }
        : ops.some(([op]) => op === 'upsert')
          ? {
              data: null,
              error: {
                code: '42703',
                message:
                  'column "landing" of relation "event_settings" does not exist',
              },
            }
          : { data: [], error: null },
    );
    await expect(
      svc.putLanding(ORG, EVT, USER, dtoOf(LandingDto, {})),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('the DTO caps sections and drops unknown top-level keys', async () => {
    expect(
      await errorsOf(LandingDto, { sections: new Array(41).fill({}) }),
    ).toBeGreaterThan(0);
    expect(await errorsOf(LandingDto, { template: 'bold' })).toBe(0);
  });
});

describe('organiser landing defaults and A/B results (GA-074)', () => {
  const orgRow = (row: unknown) => (t: string) =>
    t === 'organizers'
      ? { data: row, error: null }
      : t === 'events'
        ? { data: { id: EVT }, error: null }
        : { data: null, error: null };

  it('reads and writes only the organiser own row, audited, without an experiment', async () => {
    const { svc, calls } = build(orgRow({ id: ORG }));
    await svc.getLandingDefaults(ORG);
    const r = await svc.putLandingDefaults(
      ORG,
      USER,
      dtoOf(LandingDto, {
        template: 'poster',
        status: 'published',
        experiment: { enabled: true, variantB: { ctaLabel: 'Go' } },
      }),
    );
    expect(r.landing.template).toBe('poster');
    expect(r.landing).not.toHaveProperty('experiment');
    const own = calls.filter((c) => c.table === 'organizers');
    expect(own).toHaveLength(2);
    for (const c of own) expect(c.ops).toContainEqual(['eq', ['id', ORG]]);
    expect(calls.some((c) => c.table === 'organizer_audit_log')).toBe(true);
  });

  it('rejects an invalid default and writes nothing', async () => {
    const { svc, calls } = build(orgRow({ id: ORG }));
    await expect(
      svc.putLandingDefaults(
        ORG,
        USER,
        dtoOf(LandingDto, { template: 'nope' }),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(calls).toHaveLength(0);
  });

  it('tells an event editor which published default it inherits', async () => {
    const published = build(
      orgRow({
        landing_defaults: { status: 'published', template: 'minimal' },
      }),
    );
    expect((await published.svc.getLanding(ORG, EVT)).inherited?.template).toBe(
      'minimal',
    );
    const draft = build(
      orgRow({ landing_defaults: { status: 'draft', template: 'minimal' } }),
    );
    expect((await draft.svc.getLanding(ORG, EVT)).inherited).toBeNull();
  });

  it('adds up the A/B counters and says when the table is missing', async () => {
    const { svc } = build((t) =>
      t === 'events'
        ? { data: { id: EVT }, error: null }
        : {
            data: [
              { variant: 'a', views: 3, register_clicks: 1 },
              { variant: 'a', views: 2, register_clicks: 0 },
              { variant: 'b', views: 4, register_clicks: 2 },
              { variant: 'x', views: 9, register_clicks: 9 },
            ],
            error: null,
          },
    );
    expect(await svc.getLandingResults(ORG, EVT)).toEqual({
      ready: true,
      a: { views: 5, registerClicks: 1 },
      b: { views: 4, registerClicks: 2 },
    });
    const missing = build((t) =>
      t === 'events'
        ? { data: { id: EVT }, error: null }
        : { data: null, error: { code: '42P01', message: 'no table' } },
    );
    expect((await missing.svc.getLandingResults(ORG, EVT)).ready).toBe(false);
  });
});
