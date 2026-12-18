import express from 'express';
import cors from 'cors';
import request from 'supertest';
import { Logger } from '@nestjs/common';
import {
  allowedOrigins,
  buildCorsOptions,
  parseOrigins,
  resetCorsWarning,
} from './cors';
import { requestIdMiddleware, resolveRequestId } from './request-id';
import {
  applySecurityHeaders,
  securityHeadersMiddleware,
} from './security-headers.middleware';

function appWith(env: NodeJS.ProcessEnv) {
  const app = express();
  app.disable('x-powered-by');
  app.use(requestIdMiddleware);
  app.use(securityHeadersMiddleware);
  app.use(cors(buildCorsOptions(env)));
  app.get('/export.csv', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'text/csv');
    res.send('a,b\n');
  });
  return app;
}

describe('CORS allowlist', () => {
  it('parses a comma list and drops wildcards and junk', () => {
    expect(
      parseOrigins('https://a.example/, *, ,https://B.example,notaurl'),
    ).toEqual(['https://a.example', 'https://b.example']);
  });

  it('defaults to the local frontend outside production', () => {
    expect(allowedOrigins({})).toEqual([
      'http://localhost:3001',
      'http://127.0.0.1:3001',
    ]);
  });

  it('denies everything in production when CORS_ORIGINS is unset, warning once', () => {
    resetCorsWarning();
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    expect(allowedOrigins({ NODE_ENV: 'production' })).toEqual([]);
    expect(allowedOrigins({ NODE_ENV: 'production' })).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('answers a preflight from an allowed origin with CORS headers and a cache time', async () => {
    const res = await request(appWith({ CORS_ORIGINS: 'https://app.example' }))
      .options('/export.csv')
      .set('Origin', 'https://app.example')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'authorization,content-type');
    expect(res.headers['access-control-allow-origin']).toBe(
      'https://app.example',
    );
    expect(res.headers['access-control-max-age']).toBe('600');
    expect(res.headers['access-control-allow-methods']).toContain('PATCH');
    expect(res.headers['access-control-allow-credentials']).toBeUndefined();
  });

  it('gives an unknown origin no CORS headers at all', async () => {
    const res = await request(appWith({ CORS_ORIGINS: 'https://app.example' }))
      .options('/export.csv')
      .set('Origin', 'https://evil.example')
      .set('Access-Control-Request-Method', 'GET');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    expect(res.headers['access-control-allow-methods']).toBeUndefined();
    const get = await request(appWith({ CORS_ORIGINS: 'https://app.example' }))
      .get('/export.csv')
      .set('Origin', 'https://evil.example');
    expect(get.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('security headers and request id', () => {
  it('sets the headers, hides X-Powered-By and keeps controller headers', async () => {
    const res = await request(appWith({})).get('/export.csv');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['cross-origin-resource-policy']).toBe('same-site');
    expect(res.headers['permissions-policy']).toContain('camera=()');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['strict-transport-security']).toBeUndefined();
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['content-type']).toContain('text/csv');
  });

  it('adds HSTS only in production or behind a trusted proxy', () => {
    const set = jest.fn();
    const res = { setHeader: set, removeHeader: jest.fn() };
    applySecurityHeaders(res, { NODE_ENV: 'production' });
    expect(set).toHaveBeenCalledWith(
      'Strict-Transport-Security',
      expect.any(String),
    );
    set.mockClear();
    applySecurityHeaders(res, { TRUST_PROXY: 'true' });
    expect(set).toHaveBeenCalledWith(
      'Strict-Transport-Security',
      expect.any(String),
    );
    set.mockClear();
    applySecurityHeaders(res, {});
    expect(set).not.toHaveBeenCalledWith(
      'Strict-Transport-Security',
      expect.any(String),
    );
  });

  it('echoes a valid X-Request-Id and replaces an invalid one', async () => {
    const good = await request(appWith({}))
      .get('/export.csv')
      .set('X-Request-Id', 'abc-12345678');
    expect(good.headers['x-request-id']).toBe('abc-12345678');
    const bad = await request(appWith({}))
      .get('/export.csv')
      .set('X-Request-Id', 'bad id with spaces!');
    expect(bad.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(resolveRequestId('short')).toMatch(/^[0-9a-f-]{36}$/);
    expect(resolveRequestId('a'.repeat(65))).toMatch(/^[0-9a-f-]{36}$/);
    expect(resolveRequestId(undefined)).toMatch(/^[0-9a-f-]{36}$/);
  });
});
