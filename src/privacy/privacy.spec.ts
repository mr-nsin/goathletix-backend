import type { SupabaseService } from '../supabase.service';
import { EXPORT_SOURCES, PrivacyService } from './privacy.service';

const USER = {
  id: '22222222-2222-4222-8222-222222222222',
  email: 'me@x.com',
  phone: null,
};

type Answer = { data?: unknown; error?: { code?: string; message: string } };
function world(answers: Record<string, Answer> = {}) {
  const calls: Array<{ table: string; op: string; args: unknown[] }> = [];
  const from = (table: string) => {
    const self: unknown = new Proxy(
      {},
      {
        get(_t, prop: string) {
          if (prop === 'then')
            return (done: (r: unknown) => unknown) =>
              Promise.resolve({
                data: null,
                error: null,
                ...answers[table],
              }).then(done);
          return (...args: unknown[]) => {
            calls.push({ table, op: prop, args });
            return self;
          };
        },
      },
    );
    return self;
  };
  return {
    service: new PrivacyService({
      client: { from },
    } as unknown as SupabaseService),
    calls,
  };
}

describe('privacy', () => {
  it('scopes every export query to the caller and writes nothing', async () => {
    const w = world();
    await w.service.export(USER);
    for (const source of EXPORT_SOURCES) {
      const filters = w.calls.filter(
        (c) => c.table === source.table && (c.op === 'eq' || c.op === 'or'),
      );
      expect(filters).toHaveLength(1);
      expect(JSON.stringify(filters[0].args)).toContain(USER.id);
    }
    expect(
      w.calls.some((c) =>
        ['insert', 'update', 'delete', 'upsert'].includes(c.op),
      ),
    ).toBe(false);
    expect(EXPORT_SOURCES.some((s) => /qr_|token/.test(s.columns))).toBe(false);
  });

  it('lists a missing table as unavailable instead of failing', async () => {
    const w = world({
      event_reviews: { error: { code: 'PGRST205', message: 'none' } },
    });
    const out = await w.service.export(USER);
    expect(out.unavailable).toEqual(['reviews']);
  });

  it('only records a deletion request, and a second one is not an error', async () => {
    const w = world({
      privacy_requests: {
        data: { created_at: '2026-12-24T00:00:00Z' },
      },
    });
    await w.service.requestDeletion(USER.id);
    expect(w.calls.filter((c) => c.op === 'delete')).toHaveLength(0);
    expect(w.calls.find((c) => c.op === 'insert')?.args[0]).toEqual({
      user_id: USER.id,
      kind: 'deletion',
    });
  });

  it('says setup is needed before the SQL is applied', async () => {
    const w = world({
      privacy_requests: { error: { code: '42P01', message: 'none' } },
    });
    await expect(w.service.deletionStatus(USER.id)).resolves.toEqual({
      setup_needed: true,
      requested_at: null,
    });
  });
});
