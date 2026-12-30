import {
  ForbiddenException,
  HttpException,
  NotFoundException,
  UnauthorizedException,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { fakeDb, type Row } from '../payments/fake-db';
import {
  generateApiKey,
  hashApiKey,
} from '../organiser/platform/api-keys.logic';
import { ApiKeysService } from '../organiser/platform/api-keys.service';
import type { SupabaseService } from '../supabase.service';
import { ApiKeyGuard, PER_KEY_PER_MINUTE } from './api-key.guard';
import { PublicApiController } from './public-api.controller';
import { PublicApiService } from './public-api.service';

/** fakeDb has no range or count; add them. */
function db(tables: Record<string, Row[]>) {
  const base = fakeDb(tables);
  const from = (table: string) => {
    const q = base.client.from(table) as unknown as Record<string, unknown> & {
      then: (done: (v: { data: Row[] }) => unknown) => Promise<unknown>;
    };
    q.range = () => ({
      then: (done: (v: unknown) => unknown) =>
        q.then((v) => done({ ...v, count: v.data.length })),
    });
    return q;
  };
  return { tables: base.tables, client: { from } } as unknown as {
    tables: Record<string, Row[]>;
  } & SupabaseService;
}

const mine = generateApiKey();
const narrow = generateApiKey();
const revoked = generateApiKey();

function setup() {
  const key = (id: string, plaintext: string, extra: Row = {}) => ({
    id,
    organizer_id: 'org1',
    key_hash: hashApiKey(plaintext),
    scopes: ['events.read', 'participants.read'],
    revoked_at: null,
    ...extra,
  });
  const store = db({
    organiser_api_keys: [
      key('k1', mine),
      key('k2', narrow, { scopes: ['events.read'] }),
      key('k3', revoked, { revoked_at: '2027-01-01' }),
    ],
    events: [
      { id: 'e1', organizer_id: 'org1', event_name: 'Mine', deleted_at: null },
      {
        id: 'e2',
        organizer_id: 'org2',
        event_name: 'Theirs',
        deleted_at: null,
      },
    ],
    tickets: [
      {
        id: 't1',
        event_id: 'e1',
        status: 'confirmed',
        qr_token: 'secret-token',
        attendee_birth_year: 1990,
        form_answers: { address: 'x' },
        participants: {
          full_name: 'A',
          email: 'a@x.test',
          birth_date: '1990-01-01',
          phone: '9999999999',
          id_proof_path: 'p',
        },
      },
      { id: 't2', event_id: 'e2', status: 'confirmed' },
    ],
  });
  return {
    guard: new ApiKeyGuard(new ApiKeysService(store), new Reflector()),
    api: new PublicApiService(store),
  };
}

function call(
  headers: Record<string, string>,
  handler: 'events' | 'registrations',
) {
  const req: Record<string, unknown> = { headers, ip: '10.0.0.1' };
  const context = {
    getHandler: () =>
      PublicApiController.prototype[handler] as unknown as () => void,
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => ({ setHeader: () => undefined }),
    }),
  } as unknown as ExecutionContext;
  return { req, context };
}

const bearer = (k: string) => ({ authorization: `Bearer ${k}` });

describe('read-only API', () => {
  it('accepts a live key by either header and takes the organiser from the key', async () => {
    const { guard } = setup();
    for (const headers of [bearer(mine), { 'x-api-key': mine }]) {
      const { req, context } = call(headers, 'events');
      await expect(guard.canActivate(context)).resolves.toBe(true);
      expect(req.apiKey).toEqual({ id: 'k1', organizerId: 'org1' });
    }
  });

  it('refuses no key, a malformed one, an unknown one and a revoked one alike', async () => {
    const { guard } = setup();
    for (const headers of [
      {},
      bearer('nonsense'),
      bearer(generateApiKey()),
      bearer(hashApiKey(mine)),
      bearer(revoked),
    ])
      await expect(
        guard.canActivate(call(headers as never, 'events').context),
      ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('refuses a key without the scope', async () => {
    const { guard } = setup();
    await expect(
      guard.canActivate(call(bearer(narrow), 'registrations').context),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('limits each key', async () => {
    const { guard } = setup();
    for (let i = 0; i < PER_KEY_PER_MINUTE; i++)
      await guard.canActivate(call(bearer(mine), 'events').context);
    await expect(
      guard.canActivate(call(bearer(mine), 'events').context),
    ).rejects.toBeInstanceOf(HttpException);
  });

  it('lists only the organiser own events', async () => {
    const { api } = setup();
    const out = await api.events('org1', 1, 25);
    expect(out.data.map((e) => e.name)).toEqual(['Mine']);
    expect(out.meta).toEqual({ total: 1, page: 1, limit: 25, totalPages: 1 });
  });

  it('never reads another organiser registrations', async () => {
    const { api } = setup();
    await expect(api.registrations('org1', 'e2', 1, 25)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('returns minimal personal fields only', async () => {
    const { api } = setup();
    const out = await api.registrations('org1', 'e1', 1, 25);
    expect(out.data).toHaveLength(1);
    expect(Object.keys(out.data[0]).sort()).toEqual([
      'bib_number',
      'checked_in_at',
      'email',
      'id',
      'name',
      'registered_at',
      'status',
      'ticket_number',
      'ticket_type',
    ]);
    expect(JSON.stringify(out)).not.toMatch(
      /1990|9999999999|secret-token|address/,
    );
  });
});

describe('read-only API: results', () => {
  const E1 = 'e1';
  const service = (verify: boolean) =>
    new PublicApiService(
      db({
        events: [
          { id: E1, organizer_id: 'org1', deleted_at: null },
          { id: 'e2', organizer_id: 'org2', deleted_at: null },
        ],
        events_results: [
          {
            id: 'r1',
            event_id: E1,
            attendee_name: 'A',
            ticket_id: 'secret',
            verified_at: '2027-01-01',
          },
          { id: 'r2', event_id: E1, attendee_name: 'B', verified_at: null },
          { id: 'r3', event_id: 'e2', attendee_name: 'C' },
        ],
        event_settings: [{ event_id: E1, verify_winners: verify }],
      }),
    );

  it('lists one event of this organiser and marks what is published', async () => {
    const out = await service(true).results('org1', E1, 1, 25);
    expect(out.data.map((r) => [r.name, r.verified, r.published])).toEqual([
      ['A', true, true],
      ['B', false, false],
    ]);
    expect(JSON.stringify(out)).not.toContain('secret');
    const all = await service(false).results('org1', E1, 1, 25);
    expect(all.data.every((r) => r.published)).toBe(true);
  });

  it('refuses another organiser', async () => {
    await expect(
      service(false).results('org1', 'e2', 1, 25),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
