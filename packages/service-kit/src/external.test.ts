import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { AppError, fetchExternal, TtlCache } from './index.js';

const schema = z.object({ value: z.number() });
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const call = (extra: Partial<Parameters<typeof fetchExternal>[0]> = {}) =>
  fetchExternal({ api: 'TestAPI', url: new URL('https://example.test/x'), timeoutMs: 1000, schema, ...extra });
const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return 'no error';
  } catch (err) {
    return err instanceof AppError ? `${err.code}: ${err.message}` : String(err);
  }
};

afterEach(() => vi.unstubAllGlobals());

describe('fetchExternal', () => {
  it('sends a JSON body as POST with content-type', async () => {
    const fetchMock = vi.fn(async () => json(200, { value: 2 }));
    vi.stubGlobal('fetch', fetchMock);
    await call({ body: { q: 'x' }, headers: { 'x-test': '1' } });
    const [, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(init).toMatchObject({ method: 'POST', body: '{"q":"x"}' });
    expect(init.headers).toMatchObject({ 'content-type': 'application/json', 'x-test': '1' });
  });

  it('returns validated data, ignoring unknown fields', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(200, { value: 1, extra: 'ignored' })));
    expect((await call()).data).toEqual({ value: 1 });
  });

  it('maps statuses, timeouts, network errors and bad bodies to clear codes', async () => {
    const cases: [() => Promise<Response>, string][] = [
      [async () => json(401, { message: 'bad key' }), 'UPSTREAM_AUTH_FAILED'],
      [async () => json(402, {}), 'UPSTREAM_QUOTA_EXCEEDED'],
      [async () => json(429, {}), 'UPSTREAM_RATE_LIMITED'],
      [async () => json(503, {}), 'UPSTREAM_UNAVAILABLE'],
      [async () => json(418, {}), 'UPSTREAM_ERROR'],
      [async () => new Response('<html>oops</html>', { status: 200 }), 'UPSTREAM_INVALID_RESPONSE'],
      [async () => json(200, { other: 1 }), 'UPSTREAM_INVALID_RESPONSE'],
      [() => Promise.reject(new DOMException('t', 'TimeoutError')), 'UPSTREAM_TIMEOUT'],
      [() => Promise.reject(new TypeError('fetch failed', { cause: new Error('getaddrinfo ENOTFOUND') })), 'UPSTREAM_UNAVAILABLE'],
    ];
    for (const [impl, code] of cases) {
      vi.stubGlobal('fetch', vi.fn(impl));
      expect(await codeOf(call())).toMatch(new RegExp(`^${code}: TestAPI`));
    }
  });

  it('lets the caller map or accept a status, and never puts secrets in messages', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(404, { value: 0 })));
    expect((await call({ mapStatus: () => null })).data).toEqual({ value: 0 });

    vi.stubGlobal('fetch', vi.fn(async () => json(401, { message: 'key sk-secret-123 is invalid' })));
    const msg = await codeOf(call({ secrets: ['sk-secret-123'] }));
    expect(msg).toContain('[REDACTED]');
    expect(msg).not.toContain('sk-secret-123');
  });
});

describe('TtlCache', () => {
  it('caches until the TTL expires and shares concurrent loads', async () => {
    let now = 0;
    const cache = new TtlCache<number>(1000, 10, () => now);
    const load = vi.fn(async () => 42);
    const [a, b] = await Promise.all([cache.getOrLoad('k', load), cache.getOrLoad('k', load)]);
    expect([a.value, b.value, load.mock.calls.length]).toEqual([42, 42, 1]);
    expect((await cache.getOrLoad('k', load)).cached).toBe(true);
    now = 1001;
    expect((await cache.getOrLoad('k', load)).cached).toBe(false);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('does not cache failures, and ttl 0 disables caching', async () => {
    const cache = new TtlCache<number>(1000);
    await expect(cache.getOrLoad('k', async () => Promise.reject(new Error('x')))).rejects.toThrow('x');
    expect((await cache.getOrLoad('k', async () => 1)).cached).toBe(false);
    const off = new TtlCache<number>(0);
    await off.getOrLoad('k', async () => 1);
    expect((await off.getOrLoad('k', async () => 2)).value).toBe(2);
  });

  it('drops the oldest entry when full', () => {
    const cache = new TtlCache<number>(1000, 2);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('c', 3);
    expect([cache.get('a'), cache.get('b'), cache.get('c')]).toEqual([undefined, 2, 3]);
  });
});

describe('RateLimiter', () => {
  it('allows `limit` calls per window', async () => {
    const { RateLimiter } = await import('./index.js');
    let now = 0;
    const rl = new RateLimiter(2, 60_000, () => now);
    expect([rl.tryAcquire(), rl.tryAcquire(), rl.tryAcquire()]).toEqual([true, true, false]);
    expect(rl.retryAfterMs()).toBe(60_000);
    now = 60_000;
    expect(rl.tryAcquire()).toBe(true);
  });
});
