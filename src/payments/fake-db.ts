/** A small in-memory stand-in for the Supabase client, for the payment tests. */
export type Row = Record<string, unknown>;

export function fakeDb(
  tables: Record<string, Row[]>,
  options: {
    missing?: string[];
    unique?: Record<string, string>;
    rpc?: (name: string, args: Row) => unknown;
  } = {},
) {
  let seq = 0;
  const from = (table: string) => {
    const filters: ((r: Row) => boolean)[] = [];
    let action: 'select' | 'insert' | 'update' | 'delete' = 'select';
    let payload: Row[] = [];
    let max = Infinity;
    const run = () => {
      if (options.missing?.includes(table))
        return { data: null, error: { code: 'PGRST205', message: 'no table' } };
      const rows = (tables[table] ??= []);
      if (action === 'insert') {
        const key = options.unique?.[table];
        for (const p of payload) {
          if (key && rows.some((r) => p[key] && r[key] === p[key]))
            return {
              data: null,
              error: { code: '23505', message: 'duplicate' },
            };
          rows.push({ id: `${table}-${++seq}`, ...p });
        }
        // As with insert().select(): the new rows come back.
        return {
          data: rows.slice(rows.length - payload.length).map((r) => ({ ...r })),
          error: null,
        };
      }
      // `a.b` filters read embedded rows.
      const hit = rows.filter((r) => filters.every((f) => f(r))).slice(0, max);
      if (action === 'update') hit.forEach((r) => Object.assign(r, payload[0]));
      if (action === 'delete')
        tables[table] = rows.filter((r) => !hit.includes(r));
      return { data: hit.map((r) => ({ ...r })), error: null };
    };
    const value = (r: Row, c: string): unknown =>
      c.split('.').reduce<unknown>((v, k) => (v as Row | undefined)?.[k], r);
    const q = {
      select: () => q,
      insert: (p: Row | Row[]) => {
        action = 'insert';
        payload = Array.isArray(p) ? p : [p];
        return q;
      },
      update: (p: Row) => {
        action = 'update';
        payload = [p];
        return q;
      },
      delete: () => {
        action = 'delete';
        return q;
      },
      eq: (c: string, v: unknown) => (
        filters.push((r) => value(r, c) === v),
        q
      ),
      neq: (c: string, v: unknown) => (
        filters.push((r) => value(r, c) !== v),
        q
      ),
      in: (c: string, v: unknown[]) => (
        filters.push((r) => v.includes(value(r, c))),
        q
      ),
      not: (c: string, _op: string, v: unknown) => (
        filters.push((r) => (value(r, c) ?? null) !== v),
        q
      ),
      lt: (c: string, v: string) => (
        filters.push((r) => String(value(r, c)) < v),
        q
      ),
      is: (c: string, v: unknown) => (
        filters.push((r) => (value(r, c) ?? null) === v),
        q
      ),
      order: () => q,
      limit: (n: number) => ((max = n), q),
      single: () => q.maybeSingle(),
      maybeSingle: () => {
        const res = run();
        return Promise.resolve({
          data: res.data?.[0] ?? null,
          error: res.error,
        });
      },
      then: <T>(done: (v: ReturnType<typeof run>) => T) =>
        Promise.resolve(run()).then(done),
    };
    return q;
  };
  return {
    tables,
    client: {
      from,
      rpc: (name: string, args: Row) =>
        Promise.resolve(
          options.rpc
            ? { data: options.rpc(name, args), error: null }
            : { data: null, error: { code: 'PGRST202', message: 'none' } },
        ),
    },
  };
}
