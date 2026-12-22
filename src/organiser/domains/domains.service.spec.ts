import { HttpException } from '@nestjs/common';
import type { SupabaseService } from '../../supabase.service';
import type { DnsResolver } from './dns-verify';
import { ManualDomainHosting, type DomainHosting } from './domain-hosting';
import { CLAIM_TTL_MS, DomainsService } from './domains.service';

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER = '99999999-9999-4999-8999-999999999999';
const USER = '22222222-2222-4222-8222-222222222222';
const ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const EVT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const HOST = 'events.yourclub.com';
const TARGET = 'edge.goathletix.net';

type Op = [string, unknown[]];
interface Query {
  table: string;
  ops: Op[];
}
interface Answer {
  data?: unknown;
  error?: { code?: string; message: string } | null;
}

function world(answer: (q: Query) => Answer | undefined) {
  const queries: Query[] = [];
  const from = (table: string) => {
    const query: Query = { table, ops: [] };
    queries.push(query);
    const target: Record<string, unknown> = {
      then: (done: (r: unknown) => unknown, fail?: (e: unknown) => unknown) =>
        Promise.resolve({ data: null, error: null, ...answer(query) }).then(
          done,
          fail,
        ),
    };
    const self: unknown = new Proxy(target, {
      get(t, prop: string) {
        if (prop in t) return t[prop];
        return (...args: unknown[]) => {
          query.ops.push([prop, args]);
          return self;
        };
      },
    });
    return self;
  };
  return {
    supabase: { client: { from } } as unknown as SupabaseService,
    queries,
  };
}

const has = (q: Query, op: string) => q.ops.some(([n]) => n === op);
const eq = (q: Query, col: string) =>
  q.ops.find(([n, a]) => n === 'eq' && a[0] === col)?.[1][1];
const writes = (q: Query[], op: string) =>
  q.filter((x) => x.table === 'organiser_domains' && has(x, op));

const row = (extra: object = {}) => ({
  id: ID,
  organizer_id: ORG,
  event_id: null,
  hostname: HOST,
  verification_token: 'tok',
  status: 'pending',
  last_error: null,
  verified_at: null,
  last_checked_at: null,
  created_at: new Date().toISOString(),
  ...extra,
});

const dnsOk: DnsResolver = {
  resolveTxt: () => Promise.resolve([['tok']]),
  resolveCname: () => Promise.resolve([TARGET]),
  resolve4: () => Promise.resolve([]),
};
const dnsDown: DnsResolver = {
  resolveTxt: () =>
    Promise.reject(Object.assign(new Error('x'), { code: 'ETIMEOUT' })),
  resolveCname: () => Promise.resolve([]),
  resolve4: () => Promise.resolve([]),
};
const dnsGone: DnsResolver = {
  resolveTxt: () => Promise.resolve([['wrong']]),
  resolveCname: () => Promise.resolve([]),
  resolve4: () => Promise.resolve([]),
};

const service = (
  supabase: SupabaseService,
  dns: DnsResolver = dnsOk,
  hosting: DomainHosting = new ManualDomainHosting(),
) => new DomainsService(supabase, dns, hosting);

const status = async (p: Promise<unknown>) => {
  const e = await p.then(
    () => null,
    (x: unknown) => x,
  );
  return e instanceof HttpException ? e.getStatus() : 'resolved';
};

/** Own list is empty; `holder` is whoever already has the hostname. */
const claimWorld = (holder: object | null) =>
  world((q) => {
    if (q.table !== 'organiser_domains') return undefined;
    if (has(q, 'insert')) return { data: row() };
    if (eq(q, 'hostname')) return { data: holder };
    return { data: [] };
  });

const env = { ...process.env };
beforeEach(() => {
  process.env.CUSTOM_DOMAIN_TARGET = TARGET;
  process.env.PLATFORM_HOSTS = 'goathletix.in';
});
afterAll(() => {
  process.env = env;
});

describe('add', () => {
  it('stores the cleaned name with a random token', async () => {
    const w = claimWorld(null);
    const out = await service(w.supabase).add(ORG, USER, {
      hostname: ' Events.YourClub.com. ',
    });
    const inserted = writes(w.queries, 'insert')[0].ops.find(
      ([n]) => n === 'insert',
    )![1][0] as Record<string, string>;
    expect(inserted.hostname).toBe(HOST);
    expect(inserted.organizer_id).toBe(ORG);
    expect(inserted.verification_token).toMatch(/^ga-verify-[0-9a-f]{40}$/);
    expect(out.records.txt.name).toBe(`_goathletix.${HOST}`);
    expect(out).not.toHaveProperty('verification_token');
  });

  it('refuses our own domain without writing', async () => {
    const w = claimWorld(null);
    await expect(
      status(
        service(w.supabase).add(ORG, USER, { hostname: 'a.goathletix.in' }),
      ),
    ).resolves.toBe(400);
    expect(writes(w.queries, 'insert')).toHaveLength(0);
  });

  it('refuses a name another organiser is verifying (takeover)', async () => {
    const w = claimWorld(row({ organizer_id: OTHER }));
    await expect(
      status(service(w.supabase).add(ORG, USER, { hostname: HOST })),
    ).resolves.toBe(409);
    expect(writes(w.queries, 'delete')).toHaveLength(0);
    expect(writes(w.queries, 'insert')).toHaveLength(0);
  });

  it('never releases a verified claim, however old', async () => {
    const w = claimWorld(
      row({
        organizer_id: OTHER,
        status: 'verified',
        verified_at: '2020-01-01T00:00:00Z',
        created_at: '2020-01-01T00:00:00Z',
      }),
    );
    await expect(
      status(service(w.supabase).add(ORG, USER, { hostname: HOST })),
    ).resolves.toBe(409);
    expect(writes(w.queries, 'delete')).toHaveLength(0);
  });

  it('releases an unverified claim after 72 hours', async () => {
    const w = claimWorld(
      row({
        organizer_id: OTHER,
        created_at: new Date(Date.now() - CLAIM_TTL_MS - 1000).toISOString(),
      }),
    );
    await service(w.supabase).add(ORG, USER, { hostname: HOST });
    expect(writes(w.queries, 'delete')).toHaveLength(1);
    expect(writes(w.queries, 'insert')).toHaveLength(1);
  });

  it('checks the event belongs to the organiser before anything else', async () => {
    const w = world(() => ({ data: null }));
    await expect(
      status(
        service(w.supabase).add(ORG, USER, { hostname: HOST, eventId: EVT }),
      ),
    ).resolves.toBe(404);
    expect(w.queries.map((q) => q.table)).toEqual(['events']);
    expect(eq(w.queries[0], 'organizer_id')).toBe(ORG);
  });
});

describe('list and setup', () => {
  it('answers setup_needed when the table is missing', async () => {
    const w = world(() => ({ error: { code: 'PGRST205', message: 'x' } }));
    const out = await service(w.supabase).list(ORG);
    expect(out).toMatchObject({ domains: [], setup_needed: true });
    expect(out.hosting.provider).toBe('manual');
  });

  it('gives a clear 503 on writes and a 404 publicly when the table is missing', async () => {
    const w = world(() => ({ error: { code: '42P01', message: 'x' } }));
    await expect(
      status(service(w.supabase).add(ORG, USER, { hostname: HOST })),
    ).resolves.toBe(503);
    await expect(status(service(w.supabase).resolve(HOST))).resolves.toBe(404);
  });
});

describe('check', () => {
  const run = async (
    current: object,
    dns: DnsResolver,
    hosting?: DomainHosting,
  ) => {
    const w = world((q) =>
      q.table === 'organiser_domains' ? { data: row(current) } : undefined,
    );
    await service(w.supabase, dns, hosting).check(ORG, USER, ID);
    const update = writes(w.queries, 'update')[0];
    expect(eq(update, 'organizer_id')).toBe(ORG);
    return update.ops.find(([n]) => n === 'update')![1][0] as Record<
      string,
      unknown
    >;
  };

  it('marks proven DNS verified, never active, with manual hosting', async () => {
    const change = await run({}, dnsOk);
    expect(change.status).toBe('verified');
    expect(change.verified_at).toBeTruthy();
  });

  it('marks active only when the host says it is attached', async () => {
    const change = await run({}, dnsOk, {
      provider: 'fake',
      attach: () => Promise.resolve({ state: 'attached', note: '' }),
      detach: () => Promise.resolve(),
    });
    expect(change.status).toBe('active');
  });

  it('keeps a live domain through a resolver timeout', async () => {
    const change = await run(
      { status: 'verified', verified_at: '2026-01-01T00:00:00Z' },
      dnsDown,
    );
    expect(change).not.toHaveProperty('status');
    expect(change).not.toHaveProperty('verified_at');
    expect(change.last_error).toBeTruthy();
  });

  it('takes a domain offline when its proof is gone', async () => {
    const change = await run(
      { status: 'verified', verified_at: '2026-01-01T00:00:00Z' },
      dnsGone,
    );
    expect(change).toMatchObject({ status: 'failed', verified_at: null });
  });

  it('limits repeat checks', async () => {
    const w = world(() => ({
      data: row({ last_checked_at: new Date().toISOString() }),
    }));
    await expect(
      status(service(w.supabase).check(ORG, USER, ID)),
    ).resolves.toBe(429);
    expect(writes(w.queries, 'update')).toHaveLength(0);
  });

  it('limits one organiser to ten checks a minute', async () => {
    const w = world(() => ({ data: row() }));
    const s = service(w.supabase);
    for (let i = 0; i < 10; i++) await s.check(ORG, USER, ID);
    await expect(status(s.check(ORG, USER, ID))).resolves.toBe(429);
  });
});

describe('resolve', () => {
  const found = (eventId: string | null, owns = true) =>
    world((q) => {
      if (q.table === 'events') return { data: owns ? { id: EVT } : null };
      return {
        data: {
          organizer_id: ORG,
          event_id: eventId,
          status: 'verified',
          organizer: { slug: 'club' },
        },
      };
    });

  it('returns only ids and slug, for verified or active names', async () => {
    const w = found(null);
    await expect(service(w.supabase).resolve(`${HOST}:443`)).resolves.toEqual({
      organizerId: ORG,
      slug: 'club',
      eventId: null,
    });
    expect(w.queries[0].ops).toContainEqual([
      'in',
      ['status', ['verified', 'active']],
    ]);
  });

  it('404s an unknown host and junk input', async () => {
    const w = world(() => ({ data: null }));
    await expect(status(service(w.supabase).resolve(HOST))).resolves.toBe(404);
    await expect(
      status(service(w.supabase).resolve('127.0.0.1')),
    ).resolves.toBe(404);
  });

  it('refuses another event on an event domain or another organiser event', async () => {
    await expect(
      status(service(found(ID).supabase).resolve(HOST, EVT)),
    ).resolves.toBe(404);
    await expect(
      status(service(found(null, false).supabase).resolve(HOST, EVT)),
    ).resolves.toBe(404);
    await expect(
      status(service(found(EVT).supabase).resolve(HOST, EVT)),
    ).resolves.toBe('resolved');
  });
});

describe('public organiser page (GA-074 phase 2)', () => {
  const build = (events: unknown[], org: unknown) => {
    const w = world((q) => {
      if (q.table === 'events') return { data: events };
      const cols = q.ops.find(([n]) => n === 'select')?.[1][0];
      if (cols === 'description')
        return { data: { description: ' About us ' } };
      if (cols === 'brand_color')
        return { error: { code: '42703', message: 'no column' } };
      if (cols === 'landing_defaults')
        return {
          data: {
            landing_defaults: { status: 'published', template: 'poster' },
          },
        };
      return { data: org };
    });
    const service = new DomainsService(
      w.supabase,
      dnsOk,
      new ManualDomainHosting(),
    );
    return { service, queries: w.queries };
  };
  const event = (id: string, start: string) => ({
    id,
    event_name: id,
    city: null,
    start_date: start,
    end_date: null,
  });
  const org = { id: ORG, name: 'Club', logo_url: null, slug: 'club' };

  it('lists only public published events, split into upcoming and past', async () => {
    const { service, queries } = build(
      [
        event('later', '2999-02-01'),
        event('soon', '2999-01-01'),
        event('old', '2000-01-01'),
      ],
      org,
    );
    const r = await service.organiserPage('club');
    expect(r.events.map((e) => e.id)).toEqual(['soon', 'later']);
    expect(r.past.map((e) => e.id)).toEqual(['old']);
    expect(r).toMatchObject({ bio: 'About us', brandColor: null });
    expect(r.theme?.template).toBe('poster');
    const q = queries.find((x) => x.table === 'events')!;
    expect(eq(q, 'visibility')).toBe('public');
    expect(eq(q, 'publication_status')).toBe('published');
    expect(eq(q, 'organizer_id')).toBe(ORG);
  });

  it('answers 404 for an unknown or malformed slug', async () => {
    const { service } = build([], null);
    await expect(service.organiserPage('nobody')).rejects.toMatchObject({
      status: 404,
    });
    await expect(service.organiserPage('../x')).rejects.toMatchObject({
      status: 404,
    });
  });
});
