import type { SupabaseService } from '../../supabase.service';
import type { DnsResolver } from './dns-verify';
import { ManualDomainHosting } from './domain-hosting';
import { DomainRecheck } from './domain-recheck';
import { DomainsService } from './domains.service';

const TARGET = 'edge.goathletix.net';
const HOUR = 3_600_000;

const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const row = (extra: object = {}) => ({
  id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  organizer_id: '11111111-1111-4111-8111-111111111111',
  event_id: null,
  hostname: 'events.yourclub.com',
  verification_token: 'tok',
  status: 'verified',
  last_error: null,
  verified_at: ago(100 * HOUR),
  last_checked_at: ago(25 * HOUR),
  created_at: ago(100 * HOUR),
  ...extra,
});

/** Answers the list with `rows` and every update with the row plus the change. */
function world(rows: Array<ReturnType<typeof row>>) {
  const updates: Array<Record<string, unknown>> = [];
  const audits: Array<Record<string, unknown>> = [];
  const from = (table: string) => {
    let change: Record<string, unknown> | undefined;
    const self: unknown = new Proxy(
      {},
      {
        get(_t, prop: string) {
          if (prop === 'then')
            return (done: (r: unknown) => unknown) =>
              Promise.resolve({
                data: change ? { ...rows[0], ...change } : rows,
                error: null,
              }).then(done);
          return (arg: Record<string, unknown>) => {
            if (prop === 'update') {
              change = arg;
              updates.push(arg);
            }
            if (prop === 'insert' && table === 'organizer_audit_log')
              audits.push(arg);
            return self;
          };
        },
      },
    );
    return self;
  };
  return {
    supabase: { client: { from } } as unknown as SupabaseService,
    updates,
    audits,
  };
}

const gone: DnsResolver = {
  resolveTxt: () =>
    Promise.reject(Object.assign(new Error(), { code: 'ENOTFOUND' })),
  resolveCname: () => Promise.resolve([]),
  resolve4: () => Promise.resolve([]),
};
const fine: DnsResolver = {
  resolveTxt: () => Promise.resolve([['tok']]),
  resolveCname: () => Promise.resolve([TARGET]),
  resolve4: () => Promise.resolve([]),
};

const service = (s: SupabaseService, dns: DnsResolver) =>
  new DomainsService(s, dns, new ManualDomainHosting());

describe('scheduled domain re-check', () => {
  const before = process.env.CUSTOM_DOMAIN_TARGET;
  beforeEach(() => (process.env.CUSTOM_DOMAIN_TARGET = TARGET));
  afterAll(() => {
    if (before === undefined) delete process.env.CUSTOM_DOMAIN_TARGET;
    else process.env.CUSTOM_DOMAIN_TARGET = before;
  });

  it('takes a live domain offline only after two failed checks in a row', async () => {
    const w = world([row()]);
    const s = service(w.supabase, gone);
    await expect(s.recheckDue()).resolves.toBe(1);
    expect(w.updates[0].status).toBeUndefined();
    expect(w.updates[0].last_error).toContain('TXT');
    expect(w.audits).toHaveLength(0);
    await s.recheckDue();
    expect(w.updates[1]).toMatchObject({
      status: 'verifying',
      verified_at: null,
    });
    expect(w.audits[0]).toMatchObject({
      action: 'domain.recheck',
      actor_kind: 'system',
      actor_user_id: null,
    });
  });

  it('leaves alone domains checked recently and claims given up on', async () => {
    const w = world([
      row({ last_checked_at: ago(HOUR) }),
      row({
        status: 'pending',
        verified_at: null,
        created_at: ago(30 * 24 * HOUR),
      }),
    ]);
    await expect(service(w.supabase, fine).recheckDue()).resolves.toBe(0);
    expect(w.updates).toHaveLength(0);
  });

  it('proves a newly pointed domain without anyone pressing Check', async () => {
    const w = world([
      row({
        status: 'pending',
        verified_at: null,
        last_checked_at: null,
        created_at: ago(HOUR),
      }),
    ]);
    await service(w.supabase, fine).recheckDue();
    expect(w.updates[0].status).toBe('verified');
  });

  it('does nothing while the target address is not configured', async () => {
    delete process.env.CUSTOM_DOMAIN_TARGET;
    const w = world([row()]);
    await expect(service(w.supabase, gone).recheckDue()).resolves.toBe(0);
    expect(w.updates).toHaveLength(0);
  });

  it('never lets a failed round escape the timer', async () => {
    const domains = {
      recheckDue: () => Promise.reject(new Error('down')),
    } as unknown as DomainsService;
    await expect(new DomainRecheck(domains).tick()).resolves.toBeUndefined();
  });
});
