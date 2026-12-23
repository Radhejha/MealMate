import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { isErrorResponse } from '@mealmate/contracts';
import { AppError, callServiceDetailed, ConfigError, createService, loadConfig, port } from './index.js';

const make = () => {
  const app = createService({ service: 'food-service', version: '1.2.3', logLevel: 'silent' });
  app.get('/boom', async () => {
    throw new Error('secret internals');
  });
  app.get('/missing', async () => {
    throw new AppError('NOT_FOUND', 'No such thing');
  });
  app.post('/echo', async (req) => req.body);
  return app;
};

describe('createService', () => {
  it('echoes a valid x-request-id and creates one otherwise', async () => {
    const app = make();
    const a = await app.inject({ url: '/health', headers: { 'x-request-id': 'abc-123' } });
    expect(a.headers['x-request-id']).toBe('abc-123');
    const b = await app.inject({ url: '/health', headers: { 'x-request-id': 'bad id with spaces' } });
    expect(b.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('returns the shared ErrorResponse for unknown routes, AppErrors, Fastify errors and crashes', async () => {
    const app = make();
    const cases = [
      { res: await app.inject({ url: '/nope' }), status: 404, code: 'NOT_FOUND' },
      { res: await app.inject({ url: '/missing' }), status: 404, code: 'NOT_FOUND' },
      {
        res: await app.inject({ method: 'POST', url: '/echo', payload: '{bad', headers: { 'content-type': 'application/json' } }),
        status: 400,
        code: 'VALIDATION_ERROR',
      },
      { res: await app.inject({ url: '/boom' }), status: 500, code: 'INTERNAL_ERROR' },
    ];
    for (const c of cases) {
      const body = c.res.json();
      expect(c.res.statusCode).toBe(c.status);
      expect(isErrorResponse(body)).toBe(true);
      expect(body.error.code).toBe(c.code);
      expect(body.error.service).toBe('food-service');
      expect(body.error.requestId).toBe(c.res.headers['x-request-id']);
    }
    // internal error details are not leaked
    expect(cases[3]!.res.json().error.message).toBe('Internal server error');
  });
});

describe('loadConfig', () => {
  const schema = z.object({ FOOD_SERVICE_PORT: port(4001), SOME_KEY: z.string().optional() });

  it('applies defaults and treats empty values as unset', () => {
    expect(loadConfig('food-service', schema, { SOME_KEY: '' })).toEqual({ FOOD_SERVICE_PORT: 4001 });
  });

  it('lists every problem in a clear message', () => {
    expect(() => loadConfig('food-service', schema, { FOOD_SERVICE_PORT: 'abc' })).toThrow(ConfigError);
    expect(() => loadConfig('food-service', schema, { FOOD_SERVICE_PORT: 'abc' })).toThrow(/FOOD_SERVICE_PORT/);
  });
});

describe('callServiceDetailed', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('returns data, headers and duration, and sends the request id and JSON body', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true }), { headers: { 'content-type': 'application/json', 'x-data-source': 'cache' } }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const r = await callServiceDetailed({
      service: 'ai-service',
      baseUrl: 'http://127.0.0.1:4003',
      path: '/pick',
      body: { a: 1 },
      requestId: 'req-1',
      timeoutMs: 1000,
      responseSchema: z.object({ ok: z.boolean() }),
    });
    expect(r.data).toEqual({ ok: true });
    expect(r.headers.get('x-data-source')).toBe('cache');
    expect(r.durationMs).toBeGreaterThanOrEqual(0);
    const [, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(init).toMatchObject({ method: 'POST', body: '{"a":1}', headers: { 'x-request-id': 'req-1' } });
  });
});
