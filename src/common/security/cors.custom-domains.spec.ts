import cors from 'cors';
import express from 'express';
import request from 'supertest';
import { VerifiedOrigins } from '../../organiser/domains/verified-origins';
import { buildCorsDelegate, isCustomDomainRoute } from './cors';

const EVENT = '11111111-1111-4111-8111-111111111111';
const CLUB = 'https://events.myclub.in';
const ENV = { CORS_ORIGINS: 'https://app.example' };

function appWith(isVerified: (o: string) => Promise<boolean>) {
  const app = express();
  app.use(cors(buildCorsDelegate(ENV, isVerified) as cors.CorsOptionsDelegate));
  app.use((_req, res) => {
    res.status(200).send('ok');
  });
  return app;
}

/** A Supabase stub: answers the one query VerifiedOrigins makes. */
function origins(answer: () => unknown) {
  const calls: string[] = [];
  const query = {
    select: () => query,
    eq: (_c: string, value: string) => (calls.push(value), query),
    in: () => query,
    maybeSingle: () => answer(),
  };
  const service = new VerifiedOrigins({
    client: { from: () => query },
  } as never);
  return { service, calls };
}

describe('CORS for verified organiser domains', () => {
  const yes = () => Promise.resolve(true);

  it('allows a verified domain on public routes, without credentials', async () => {
    const pre = await request(appWith(yes))
      .options(`/events/${EVENT}/waitlist`)
      .set('Origin', CLUB)
      .set('Access-Control-Request-Method', 'POST');
    expect(pre.headers['access-control-allow-origin']).toBe(CLUB);
    expect(pre.headers['access-control-allow-credentials']).toBeUndefined();
    expect(pre.headers['access-control-allow-headers']).not.toMatch(
      /authorization/i,
    );
    const post = await request(appWith(yes))
      .post('/analytics/clicks')
      .set('Origin', CLUB);
    expect(post.headers['access-control-allow-origin']).toBe(CLUB);
  });

  it('keeps authenticated routes to the listed origins, without even looking up', async () => {
    const isVerified = jest.fn(yes);
    for (const [method, path] of [
      ['get', '/me/tickets'],
      ['get', '/organiser/me'],
      ['post', '/registrations'],
      ['post', `/organiser/${EVENT}/domains`],
      ['delete', `/events/${EVENT}`],
    ] as const) {
      const res = await request(appWith(isVerified))
        [method](path)
        .set('Origin', CLUB);
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    }
    expect(isVerified).not.toHaveBeenCalled();
    const listed = await request(appWith(isVerified))
      .get('/organiser/me')
      .set('Origin', 'https://app.example');
    expect(listed.headers['access-control-allow-origin']).toBe(
      'https://app.example',
    );
  });

  it('refuses a request carrying a token, an unverified origin, and a failing lookup', async () => {
    const path = `/events/${EVENT}/details`;
    const token = await request(appWith(yes))
      .get(path)
      .set('Origin', CLUB)
      .set('Authorization', 'Bearer x');
    expect(token.headers['access-control-allow-origin']).toBeUndefined();
    for (const check of [
      () => Promise.resolve(false),
      () => Promise.reject(new Error('down')),
    ]) {
      const res = await request(appWith(check)).get(path).set('Origin', CLUB);
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    }
  });

  it('matches only the listed method and path', () => {
    expect(isCustomDomainRoute('GET', `/events/${EVENT}?a=1`)).toBe(true);
    expect(isCustomDomainRoute('POST', `/events/${EVENT}`)).toBe(false);
    expect(isCustomDomainRoute('GET', '/events')).toBe(false);
    expect(isCustomDomainRoute('GET', `/events/${EVENT}/waivers`)).toBe(false);
    expect(isCustomDomainRoute('GET', '/unsubscribe/a/../../me')).toBe(false);
  });
});

describe('VerifiedOrigins', () => {
  const found = () => Promise.resolve({ data: { id: '1' }, error: null });
  const none = () => Promise.resolve({ data: null, error: null });

  it('caches both answers and shares a lookup in flight', async () => {
    const hit = origins(found);
    const both = await Promise.all([
      hit.service.isVerified(CLUB),
      hit.service.isVerified(CLUB),
    ]);
    expect(both).toEqual([true, true]);
    expect(await hit.service.isVerified(CLUB)).toBe(true);
    expect(hit.calls).toEqual(['events.myclub.in']);
    const miss = origins(none);
    expect(await miss.service.isVerified(CLUB)).toBe(false);
    expect(await miss.service.isVerified(CLUB)).toBe(false);
    expect(miss.calls).toHaveLength(1);
  });

  it('asks again once the cache has expired', async () => {
    jest.useFakeTimers();
    const hit = origins(found);
    await hit.service.isVerified(CLUB);
    jest.advanceTimersByTime(61_000);
    await hit.service.isVerified(CLUB);
    expect(hit.calls).toHaveLength(2);
    jest.useRealTimers();
  });

  it('fails closed on a database error or a hanging query', async () => {
    const broken = origins(() =>
      Promise.resolve({ data: null, error: { message: 'down' } }),
    );
    expect(await broken.service.isVerified(CLUB)).toBe(false);
    jest.useFakeTimers();
    const hanging = origins(() => new Promise(() => undefined));
    const answer = hanging.service.isVerified(CLUB);
    await jest.advanceTimersByTimeAsync(2_100);
    expect(await answer).toBe(false);
    jest.useRealTimers();
  });

  it('never looks up http, ports, addresses, null or private names', async () => {
    const hit = origins(found);
    for (const bad of [
      'http://events.myclub.in',
      'https://events.myclub.in:8443',
      'https://127.0.0.1',
      'https://localhost',
      'null',
      'https://a.myclub.in.',
    ])
      expect(await hit.service.isVerified(bad)).toBe(false);
    expect(hit.calls).toHaveLength(0);
  });
});
