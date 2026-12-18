import { HealthController } from './health.controller';
import { HealthService } from './health.service';
import type { SupabaseService } from '../supabase.service';

function supabaseWith(
  run: (signal: AbortSignal) => Promise<{ error: unknown }>,
): SupabaseService {
  return {
    client: {
      from: () => ({
        select: () => ({
          limit: () => ({
            abortSignal: (signal: AbortSignal) => run(signal),
          }),
        }),
      }),
    },
  } as unknown as SupabaseService;
}

function res() {
  const headers: Record<string, string> = {};
  const out = {
    headers,
    code: 0,
    setHeader: (k: string, v: string) => {
      headers[k] = v;
    },
    status: (c: number) => {
      out.code = c;
      return out;
    },
  };
  return out;
}

describe('HealthService.live', () => {
  it('reports ok with uptime and the package name and version', () => {
    const body = new HealthService(
      supabaseWith(() => Promise.resolve({ error: null })),
    ).live();
    expect(body.status).toBe('ok');
    expect(typeof body.uptime).toBe('number');
    expect(typeof body.name).toBe('string');
    expect(body.version).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('has no secret-looking keys', () => {
    const body = new HealthService(
      supabaseWith(() => Promise.resolve({ error: null })),
    ).live();
    expect(Object.keys(body).sort()).toEqual([
      'name',
      'status',
      'uptime',
      'version',
    ]);
  });
});

describe('HealthService.databaseUp', () => {
  beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it('is true when the read answers', async () => {
    const svc = new HealthService(
      supabaseWith(() => Promise.resolve({ error: null })),
    );
    await expect(svc.databaseUp()).resolves.toBe(true);
  });

  it('is false on a database error, without throwing', async () => {
    const svc = new HealthService(
      supabaseWith(() => Promise.resolve({ error: { message: 'boom' } })),
    );
    await expect(svc.databaseUp()).resolves.toBe(false);
  });

  it('is false when the call rejects', async () => {
    const svc = new HealthService(
      supabaseWith(() => Promise.reject(new Error('fetch failed'))),
    );
    await expect(svc.databaseUp()).resolves.toBe(false);
  });

  it('gives up after the timeout and aborts the request', async () => {
    let aborted = false;
    const svc = new HealthService(
      supabaseWith((signal) => {
        signal.addEventListener('abort', () => (aborted = true));
        return new Promise(() => undefined);
      }),
    );
    const started = Date.now();
    await expect(svc.databaseUp(undefined, 50)).resolves.toBe(false);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(aborted).toBe(true);
  });

  it('does not log the error text or a stack', async () => {
    const svc = new HealthService(
      supabaseWith(() =>
        Promise.reject(new Error('secret-host.example failed')),
      ),
    );
    await svc.databaseUp('req-12345678');
    const logged = (console.error as jest.Mock<void, [string]>).mock.calls
      .map((c) => c[0])
      .join('');
    expect(logged).toContain('req-12345678');
    expect(logged).not.toContain('secret-host');
    expect(logged).not.toContain('stack');
  });
});

describe('HealthController', () => {
  it('GET /health is live and not cached', () => {
    const ctrl = new HealthController(
      new HealthService(supabaseWith(() => Promise.resolve({ error: null }))),
    );
    expect(ctrl.live().status).toBe('ok');
    const live: unknown = Object.getOwnPropertyDescriptor(
      HealthController.prototype,
      'live',
    )?.value;
    const cache = Reflect.getMetadata('__headers__', live as object) as Array<{
      name: string;
      value: string;
    }>;
    expect(cache).toContainEqual({ name: 'Cache-Control', value: 'no-store' });
  });

  it('GET /health/ready answers 200 {db:ok} when the database is up', async () => {
    const ctrl = new HealthController(
      new HealthService(supabaseWith(() => Promise.resolve({ error: null }))),
    );
    const r = res();
    await expect(ctrl.ready({} as never, r as never)).resolves.toEqual({
      db: 'ok',
    });
    expect(r.code).toBe(200);
    expect(r.headers['Cache-Control']).toBe('no-store');
  });

  it('GET /health/ready answers 503 {db:down} when it is not', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const ctrl = new HealthController(
      new HealthService(
        supabaseWith(() => Promise.resolve({ error: { message: 'x' } })),
      ),
    );
    const r = res();
    await expect(ctrl.ready({} as never, r as never)).resolves.toEqual({
      db: 'down',
    });
    expect(r.code).toBe(503);
    expect(r.headers['Cache-Control']).toBe('no-store');
  });

  it('has no auth guard, so probes work without a token', () => {
    expect(Reflect.getMetadata('__guards__', HealthController)).toBeUndefined();
  });
});
