import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HealthResponseSchema, ProductSchema, ProductSearchResponseSchema } from '@mealmate/contracts';
import { buildApp, UNKNOWN_BARCODE } from './app.js';
import { ConfigSchema } from './config.js';

// Real Open Food Facts responses recorded on 2026-12-19. Tests never call the real API.
const fixture = (name: string) =>
  JSON.parse(fs.readFileSync(new URL(`../test/fixtures/${name}`, import.meta.url), 'utf8')) as {
    _recorded: { status: number };
    body: Record<string, unknown> & { product?: { nutriments: Record<string, unknown> } };
  };
const FOUND = fixture('off-product-20047559.json');
const NOT_FOUND = fixture('off-product-not-found.json');
const INVALID_CODE = fixture('off-product-invalid-code.json');
const SEARCH = fixture('off-search-skyr.json');

const config = (env: Record<string, string> = {}) => ConfigSchema.parse({ LOG_LEVEL: 'silent', ...env });
const reply = (status: number, body: unknown) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

let fetchMock: ReturnType<typeof vi.fn>;
/** Fake Open Food Facts: answers by URL. */
const mockOff = (impl?: (url: URL) => Promise<Response>) => {
  fetchMock = vi.fn(async (input: URL) => {
    if (impl) return impl(input);
    if (input.hostname === 'search.openfoodfacts.org') return reply(200, SEARCH.body);
    if (input.pathname.endsWith('/20047559.json')) return reply(200, FOUND.body);
    return reply(404, NOT_FOUND.body);
  });
  vi.stubGlobal('fetch', fetchMock);
};

beforeEach(() => mockOff());
afterEach(() => vi.unstubAllGlobals());

describe('food-service', () => {
  it('GET /health answers ok', async () => {
    const res = await buildApp(config()).inject({ url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(HealthResponseSchema.parse(res.json()).service).toBe('food-service');
  });

  describe('GET /products/:barcode (Open Food Facts)', () => {
    it('maps a real product to the contract, with a User-Agent and only the needed fields', async () => {
      const res = await buildApp(config()).inject({ url: '/products/20047559' });
      expect(res.statusCode).toBe(200);
      expect(ProductSchema.parse(res.json())).toEqual({
        barcode: '20047559',
        name: 'Yogurt Greek Style',
        brand: 'Pilos',
        quantity: '1 kg',
        nutrientsPer100g: { energyKcal: 121, proteinG: 4.6, carbohydratesG: 3.2, fatG: 10, sugarsG: 3.2, fiberG: 0.5, saltG: 0.1 },
        nutriScore: 'c',
      });
      const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
      expect(url.toString()).toBe(
        'https://world.openfoodfacts.org/api/v2/product/20047559.json?fields=code%2Cproduct_name%2Cbrands%2Cquantity%2Cnutriscore_grade%2Cnutriments',
      );
      expect(init.headers).toMatchObject({ 'user-agent': 'MealMate/0.1 (university student project)' });
      expect(JSON.stringify(init.headers)).not.toContain('@');
    });

    it('turns missing nutrients into null (not 0) and computes kcal from kJ if needed', async () => {
      const { salt_100g, ['energy-kcal_100g']: _kcal, ...rest } = FOUND.body.product!.nutriments;
      const body = { ...FOUND.body, product: { ...FOUND.body.product, nutriments: { ...rest, proteins_100g: 'n/a' } } };
      mockOff(async () => reply(200, body));
      const { nutrientsPer100g } = (await buildApp(config()).inject({ url: '/products/20047559' })).json();
      expect(nutrientsPer100g.saltG).toBeNull();
      expect(nutrientsPer100g.proteinG).toBeNull();
      expect(nutrientsPer100g.energyKcal).toBe(121.1); // 506.6 kJ / 4.184
      expect(nutrientsPer100g.fatG).toBe(10);
    });

    it('answers 404 PRODUCT_NOT_FOUND for "product not found" (HTTP 404) and invalid codes (HTTP 200, status 0)', async () => {
      const app = buildApp(config());
      expect(NOT_FOUND._recorded.status).toBe(404);
      const a = await app.inject({ url: '/products/4006040000003' });
      expect(a.statusCode).toBe(404);
      expect(a.json().error).toMatchObject({ code: 'PRODUCT_NOT_FOUND', service: 'food-service' });

      expect(INVALID_CODE._recorded.status).toBe(200);
      mockOff(async () => reply(200, INVALID_CODE.body));
      const b = await app.inject({ url: '/products/00000017' });
      expect(b.json().error.code).toBe('PRODUCT_NOT_FOUND');
    });

    it('caches products and "not found" answers', async () => {
      const app = buildApp(config());
      expect((await app.inject({ url: '/products/20047559' })).headers['x-data-source']).toBe('real');
      expect((await app.inject({ url: '/products/20047559' })).headers['x-data-source']).toBe('cache');
      await app.inject({ url: '/products/4006040000003' });
      await app.inject({ url: '/products/4006040000003' });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    const failures: [string, () => Promise<Response>, number, string][] = [
      ['timeout', () => Promise.reject(new DOMException('timed out', 'TimeoutError')), 504, 'UPSTREAM_TIMEOUT'],
      ['network error', () => Promise.reject(new TypeError('fetch failed')), 503, 'UPSTREAM_UNAVAILABLE'],
      ['HTTP 503', async () => reply(503, 'Service Unavailable'), 503, 'UPSTREAM_UNAVAILABLE'],
      ['HTTP 429', async () => reply(429, 'Too Many Requests'), 429, 'UPSTREAM_RATE_LIMITED'],
      ['invalid JSON', async () => reply(200, '<html>Open Food Facts is down for maintenance</html>'), 502, 'UPSTREAM_INVALID_RESPONSE'],
      ['missing status', async () => reply(200, { code: '20047559' }), 502, 'UPSTREAM_INVALID_RESPONSE'],
    ];
    for (const [name, impl, status, code] of failures) {
      it(`maps ${name} to ${status} ${code}`, async () => {
        mockOff(impl);
        const res = await buildApp(config()).inject({ url: '/products/20047559' });
        expect(res.statusCode).toBe(status);
        expect(res.json().error).toMatchObject({ code, service: 'food-service' });
        expect(res.json().error.message).toContain('Open Food Facts');
      });
    }

    it('protects the Open Food Facts rate limit without calling the API', async () => {
      const app = buildApp(config({ OFF_PRODUCT_RATE_LIMIT_PER_MIN: '2' }));
      await app.inject({ url: '/products/20047559' });
      await app.inject({ url: '/products/4006040000003' });
      const third = await app.inject({ url: '/products/12345670' });
      expect(third.statusCode).toBe(429);
      expect(third.json().error.code).toBe('UPSTREAM_RATE_LIMITED');
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('rejects an invalid barcode', async () => {
      const res = await buildApp(config()).inject({ url: '/products/abc' });
      expect(res.json().error.code).toBe('VALIDATION_ERROR');
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('GET /products/search', () => {
    it('returns up to 5 mapped products from the search API', async () => {
      const res = await buildApp(config()).inject({ url: '/products/search?q=skyr' });
      expect(res.statusCode).toBe(200);
      const { products } = ProductSearchResponseSchema.parse(res.json());
      expect(products).toHaveLength(5);
      expect(products[0]).toMatchObject({ barcode: '5400119538442', name: 'SKYR', brand: 'DELHAIZE', quantity: '500 g', nutriScore: 'a' });
      expect(products[1]).toMatchObject({ brand: 'western family', nutriScore: null, quantity: null });
      expect(products[1]!.nutrientsPer100g.energyKcal).toBe(62.9);
      expect(products[1]!.nutrientsPer100g.saltG).toBeNull();

      const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
      expect(url.origin + url.pathname).toBe('https://search.openfoodfacts.org/search');
      expect(url.searchParams.get('q')).toBe('skyr');
      expect(url.searchParams.get('page_size')).toBe('5');
      expect(init.headers).toMatchObject({ 'user-agent': 'MealMate/0.1 (university student project)' });
    });

    it('caches searches (case-insensitive) and limits searches to 10 per minute by default', async () => {
      const app = buildApp(config());
      await app.inject({ url: '/products/search?q=Skyr' });
      await app.inject({ url: '/products/search?q=skyr' });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      for (let i = 0; i < 9; i++) await app.inject({ url: `/products/search?q=item${i}` });
      const limited = await app.inject({ url: '/products/search?q=one-too-many' });
      expect(limited.statusCode).toBe(429);
      expect(limited.json().error.message).toMatch(/max 10 per minute/);
      expect(fetchMock).toHaveBeenCalledTimes(10);
    });

    it('rejects a too short search term', async () => {
      const res = await buildApp(config()).inject({ url: '/products/search?q=a' });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('FOOD_SOURCE=mock', () => {
    it('returns example data without calling Open Food Facts', async () => {
      const app = buildApp(config({ FOOD_SOURCE: 'mock' }));
      const res = await app.inject({ url: '/products/3017620422003' });
      expect(ProductSchema.parse(res.json()).barcode).toBe('3017620422003');
      expect(res.headers['x-data-source']).toBe('mock');
      expect((await app.inject({ url: `/products/${UNKNOWN_BARCODE}` })).json().error.code).toBe('PRODUCT_NOT_FOUND');
      expect((await app.inject({ url: '/products/search?q=skyr' })).json().products.length).toBeGreaterThan(0);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});
