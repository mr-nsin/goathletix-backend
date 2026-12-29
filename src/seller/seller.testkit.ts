import type { SupabaseService } from '../supabase.service';

export type Op = [string, unknown[]];
export interface Query {
  table: string;
  ops: Op[];
}

export const WRITES = ['insert', 'update', 'upsert', 'delete'];

/**
 * A chainable fake of the Supabase client. Every call is recorded; `respond` decides what the awaited
 * query returns, as `{ data }` or `{ data, error }`.
 */
export function fakeSupabase(respond: (q: Query) => unknown = () => null): {
  supabase: SupabaseService;
  queries: Query[];
} {
  const queries: Query[] = [];
  const from = (table: string) => {
    const query: Query = { table, ops: [] };
    queries.push(query);
    const target: Record<string, unknown> = {
      then: (done: (r: unknown) => unknown, fail?: (e: unknown) => unknown) => {
        const out = respond(query);
        const shaped =
          out && typeof out === 'object' && 'error' in out
            ? (out as { data: unknown; error: unknown; count?: number })
            : {
                data: out,
                error: null,
                count: Array.isArray(out) ? out.length : 0,
              };
        return Promise.resolve(shaped).then(done, fail);
      },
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
    supabase: {
      client: { from, rpc: () => Promise.resolve({ data: null, error: null }) },
    } as unknown as SupabaseService,
    queries,
  };
}

export const isWrite = (q: Query) => q.ops.some(([n]) => WRITES.includes(n));
export const eqs = (q: Query) =>
  q.ops
    .filter(([n]) => n === 'eq')
    .map(([, a]) => [String(a[0]), a[1]] as const);
export const written = (q: Query): Record<string, unknown> | undefined => {
  const op = q.ops.find(([n]) => n === 'insert' || n === 'update');
  return op ? (op[1][0] as Record<string, unknown>) : undefined;
};
