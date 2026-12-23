import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from './api';
import { aiPick, planWith } from './test-data';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const request = { fridgeItems: [{ name: 'rice' }], goal: { mealType: 'lunch' as const, targetKcal: 600 } };

afterEach(() => vi.unstubAllGlobals());

describe('api client', () => {
  it('posts to /api/meal-plan with the request id and validates the answer', async () => {
    const fetchMock = vi.fn(async () => json(200, planWith(aiPick)));
    vi.stubGlobal('fetch', fetchMock);
    const plan = await api.mealPlan(request, 'web-1');
    expect(plan.pick?.source).toBe('gemini');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/meal-plan');
    expect(init).toMatchObject({ method: 'POST', headers: { 'x-request-id': 'web-1', 'content-type': 'application/json' } });
    expect(JSON.parse(String(init.body))).toEqual(request);
  });

  it('turns an ErrorResponse into an ApiError with the body', async () => {
    const body = { error: { code: 'UPSTREAM_TIMEOUT', message: 'slow', service: 'recipe-service', requestId: 'r' } };
    vi.stubGlobal('fetch', vi.fn(async () => json(504, body)));
    const err = await api.mealPlan(request, 'r').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 504, body });
  });

  it('reports an unreachable gateway (network error, or a proxy error without ErrorResponse)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
    await expect(api.mealPlan(request, 'r')).rejects.toThrow('cannot be reached');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 502 })));
    await expect(api.mealPlan(request, 'r')).rejects.toMatchObject({ status: 502, body: null, message: expect.stringContaining('cannot be reached') });
  });

  it('rejects an answer that breaks the contract', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(200, { pick: 'nonsense' })));
    await expect(api.mealPlan(request, 'r')).rejects.toThrow('does not understand');
  });

  it('encodes the product search term and the barcode', async () => {
    const fetchMock = vi.fn(async () => json(200, { products: [] }));
    vi.stubGlobal('fetch', fetchMock);
    await api.searchProducts('greek yogurt & honey');
    expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toBe('/api/products/search?q=greek%20yogurt%20%26%20honey');
  });
});
