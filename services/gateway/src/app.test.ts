import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HealthResponseSchema, MealPlanResponseSchema, isErrorResponse, type MealPlanRequest } from '@mealmate/contracts';
import { buildApp, NO_RECIPES_MESSAGE } from './app.js';
import { ConfigSchema } from './config.js';

const config = ConfigSchema.parse({ LOG_LEVEL: 'silent' });
const app = buildApp(config);

const request: MealPlanRequest = {
  fridgeItems: [
    { name: 'chicken breast', quantity: 300, unit: 'g' },
    { name: 'rice' },
    { name: 'Rice' },
    { name: 'greek yogurt', barcode: '20047559' },
    { name: 'mystery jar', barcode: '4006040000003' },
  ],
  goal: { mealType: 'lunch', targetKcal: 600, maxKcal: 700, minProteinG: 45 },
};

// Shaped like real recipe-service / food-service answers (Spoonacular and Open Food Facts data).
const candidates = [
  {
    id: 634434,
    title: 'Basil Marinated Grilled Chicken',
    kcal: 309,
    proteinG: 48.3,
    usedIngredients: ['chicken breasts'],
    missingIngredients: ['garlic', 'lightly basil leaves', 'Garlic'],
    imageUrl: 'https://img.spoonacular.com/recipes/634434-312x231.jpg',
    sourceUrl: 'https://www.foodista.com/recipe/6FPGHLSQ/basil-marinated-grilled-chicken',
    readyInMinutes: 45,
    servings: 8,
  },
  { id: 649036, title: 'Korean Candy Chicken', kcal: 671, proteinG: 56.9, usedIngredients: ['rice', 'chicken breasts'], missingIngredients: ['eggs', 'soy sauce', 'sesame seeds'] },
];
const product = {
  barcode: '20047559',
  name: 'Yogurt Greek Style',
  brand: 'Pilos',
  quantity: '1 kg',
  nutrientsPer100g: { energyKcal: 121, proteinG: 4.6, carbohydratesG: 3.2, fatG: 10, sugarsG: 3.2, fiberG: 0.5, saltG: null },
  nutriScore: 'c',
};
const pick = { recipeId: 634434, why: 'Fits the goal.', tweak: 'Add broccoli.', source: 'gemini', promptVersion: 'pick-v1' };
// The rule-based pick for `candidates` and the goal: 671 kcal is closer to 600 than 309 kcal.
const RULE_PICK = 649036;

const json = (status: number, body: unknown, source?: string) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...(source ? { 'x-data-source': source } : {}) },
  });
const serviceError = (status: number, code: string, service: string, message: string) =>
  json(status, { error: { code, message, service, requestId: 'x' } });
const productNotFound = () => serviceError(404, 'PRODUCT_NOT_FOUND', 'food-service', 'No product found for barcode 4006040000003');

/** Fake fetch that plays the three downstream services. */
function mockDownstream(overrides: Partial<Record<'recipe' | 'food' | 'ai', () => Promise<Response>>> = {}) {
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.port === '4002') return overrides.recipe ? overrides.recipe() : json(200, { candidates }, 'real');
    if (url.port === '4001') {
      if (overrides.food) return overrides.food();
      return url.pathname.endsWith('/4006040000003') ? productNotFound() : json(200, product, 'cache');
    }
    if (url.port === '4003') return overrides.ai ? overrides.ai() : json(200, pick, 'real');
    throw new Error(`unexpected call to ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
const pathsCalled = (fetchMock: ReturnType<typeof mockDownstream>) =>
  fetchMock.mock.calls.map(([u]) => new URL(String(u)).pathname);
const bodyOfPath = (fetchMock: ReturnType<typeof mockDownstream>, path: string) => {
  const call = fetchMock.mock.calls.find(([u]) => new URL(String(u)).pathname === path)!;
  return JSON.parse(String((call[1] as RequestInit).body));
};
const mealPlan = (payload: unknown = request, headers: Record<string, string> = {}) =>
  app.inject({ method: 'POST', url: '/meal-plan', payload, headers });

const connectionRefused = () =>
  Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }));

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

describe('gateway', () => {
  it('GET /health answers ok', async () => {
    const res = await app.inject({ url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(HealthResponseSchema.parse(res.json()).service).toBe('gateway');
  });

  describe('POST /meal-plan', () => {
    it('calls recipes and products in parallel, then the AI, and returns a MealPlanResponse with meta', async () => {
      const fetchMock = mockDownstream();
      const res = await mealPlan(request, { 'x-request-id': 'trace-42' });

      expect(res.statusCode).toBe(200);
      const body = MealPlanResponseSchema.parse(res.json());
      expect(body.pick).toEqual(pick);
      expect(body.candidates).toEqual(candidates);
      // missing ingredients of the pick, without duplicates
      expect(body.shoppingList).toEqual(['garlic', 'lightly basil leaves']);
      expect(body.message).toBeUndefined();

      // recipes and both barcodes first (any order), the AI pick last
      const calls = pathsCalled(fetchMock);
      expect(calls.slice(0, 3).sort()).toEqual(['/products/20047559', '/products/4006040000003', '/recipes/search']);
      expect(calls[3]).toBe('/pick');

      // ingredient names are de-duplicated (rice / Rice)
      expect(bodyOfPath(fetchMock, '/recipes/search').ingredients).toEqual(['chicken breast', 'rice', 'greek yogurt', 'mystery jar']);
      for (const [, init] of fetchMock.mock.calls) {
        expect((init as RequestInit).headers).toMatchObject({ 'x-request-id': 'trace-42' });
      }
      // the unknown barcode is skipped (no warning), the known product goes to the AI
      expect(bodyOfPath(fetchMock, '/pick').products).toEqual([product]);
      expect(body.products).toEqual([product]);

      expect(body.meta).toMatchObject({
        requestId: 'trace-42',
        services: {
          'recipe-service': { called: true, source: 'real', calls: 1 },
          'food-service': { called: true, source: 'cache', calls: 2 },
          'ai-service': { called: true, source: 'real', calls: 1 },
        },
        warnings: [],
      });
      expect(body.meta.durationMs).toBeGreaterThanOrEqual(0);
      expect(body.meta.services['ai-service'].durationMs).toBeGreaterThanOrEqual(0);
    });

    it('really runs recipe-service and food-service at the same time', async () => {
      let releaseRecipes!: () => void;
      const recipesReleased = new Promise<void>((r) => (releaseRecipes = r));
      let foodCalledWhileRecipesPending = false;
      let recipesPending = true;
      mockDownstream({
        recipe: async () => {
          await recipesReleased;
          recipesPending = false;
          return json(200, { candidates }, 'real');
        },
        food: async () => {
          foodCalledWhileRecipesPending = recipesPending;
          return json(200, product, 'real');
        },
      });
      const pending = mealPlan();
      await new Promise((r) => setTimeout(r, 20));
      releaseRecipes();
      expect((await pending).statusCode).toBe(200);
      expect(foodCalledWhileRecipesPending).toBe(true);
    });

    it('returns 200 with an empty plan and a message when no recipe matches (AI not called)', async () => {
      const fetchMock = mockDownstream({ recipe: async () => json(200, { candidates: [] }, 'mock') });
      const res = await mealPlan();
      expect(res.statusCode).toBe(200);
      const body = MealPlanResponseSchema.parse(res.json());
      expect(body).toMatchObject({ pick: null, candidates: [], shoppingList: [], message: NO_RECIPES_MESSAGE });
      expect(body.meta.services['ai-service']).toEqual({ called: false, durationMs: null, source: null, calls: 0 });
      expect(pathsCalled(fetchMock)).not.toContain('/pick');
    });

    it('passes on external-API errors from recipe-service with their code and service', async () => {
      const cases: [number, string, string][] = [
        [502, 'UPSTREAM_AUTH_FAILED', 'Spoonacular rejected the API key (HTTP 401); check SPOONACULAR_API_KEY'],
        [503, 'UPSTREAM_QUOTA_EXCEEDED', 'Spoonacular daily quota is used up (HTTP 402)'],
        [429, 'UPSTREAM_RATE_LIMITED', 'Spoonacular rate limit reached (HTTP 429)'],
        [504, 'UPSTREAM_TIMEOUT', 'Spoonacular did not answer within 6000 ms'],
        [502, 'UPSTREAM_INVALID_RESPONSE', 'Spoonacular answered with unexpected data'],
      ];
      for (const [status, code, message] of cases) {
        mockDownstream({ recipe: async () => serviceError(status, code, 'recipe-service', message) });
        const res = await mealPlan();
        expect(res.statusCode).toBe(status);
        expect(res.json().error).toMatchObject({ code, message, service: 'recipe-service' });
      }
    });

    it('wraps other recipe-service errors as UPSTREAM_ERROR', async () => {
      mockDownstream({ recipe: async () => serviceError(500, 'INTERNAL_ERROR', 'recipe-service', 'Internal server error') });
      const res = await mealPlan();
      expect(res.statusCode).toBe(502);
      expect(res.json().error).toMatchObject({ code: 'UPSTREAM_ERROR', service: 'recipe-service' });
    });

    it('names recipe-service when it is down', async () => {
      mockDownstream({ recipe: connectionRefused });
      const res = await mealPlan();
      expect(res.statusCode).toBe(503);
      const body = res.json();
      expect(isErrorResponse(body)).toBe(true);
      expect(body.error).toMatchObject({ code: 'UPSTREAM_UNAVAILABLE', service: 'recipe-service' });
    });

    it('rejects a recipe-service answer that breaks the contract', async () => {
      mockDownstream({ recipe: async () => json(200, { candidates: [{ id: 'not-a-number' }] }) });
      const res = await mealPlan();
      expect(res.json().error).toMatchObject({ code: 'UPSTREAM_INVALID_RESPONSE', service: 'recipe-service' });
    });

    it('plans without product data when food-service fails, with a warning', async () => {
      for (const food of [
        connectionRefused,
        async () => serviceError(429, 'UPSTREAM_RATE_LIMITED', 'food-service', 'Too many Open Food Facts product requests'),
      ]) {
        const fetchMock = mockDownstream({ food });
        const res = await mealPlan();
        expect(res.statusCode).toBe(200);
        const body = MealPlanResponseSchema.parse(res.json());
        expect(body.pick).toEqual(pick);
        expect(bodyOfPath(fetchMock, '/pick').products).toEqual([]);
        expect(body.products).toEqual([]);
        expect(body.meta.warnings).toHaveLength(2); // both barcodes
        expect(body.meta.warnings[0]).toMatch(/^food-service failed for barcode \d+ \(UPSTREAM_(UNAVAILABLE|RATE_LIMITED)/);
        expect(body.meta.services['food-service']).toMatchObject({ called: true, source: null, durationMs: null });
      }
    });

    it('uses the rule-based pick with source "fallback" when ai-service fails', async () => {
      const failures: [string, () => Promise<Response>][] = [
        ['UPSTREAM_TIMEOUT', () => Promise.reject(new DOMException('timed out', 'TimeoutError'))],
        ['UPSTREAM_UNAVAILABLE', connectionRefused],
        ['UPSTREAM_AUTH_FAILED', async () => serviceError(502, 'UPSTREAM_AUTH_FAILED', 'ai-service', 'Gemini rejected the API key')],
        ['UPSTREAM_INVALID_RESPONSE', async () => json(200, { ...pick, recipeId: 999 })],
        ['UPSTREAM_INVALID_RESPONSE', async () => json(200, { recipeId: 634434 })],
      ];
      for (const [code, ai] of failures) {
        mockDownstream({ ai });
        const res = await mealPlan();
        expect(res.statusCode).toBe(200);
        const body = MealPlanResponseSchema.parse(res.json());
        expect(body.pick).toMatchObject({ recipeId: RULE_PICK, source: 'fallback', promptVersion: null });
        expect(body.candidates).toEqual(candidates);
        expect(body.shoppingList).toEqual(['eggs', 'soy sauce', 'sesame seeds']);
        expect(body.meta.services['ai-service']).toMatchObject({ called: true, source: 'fallback' });
        expect(body.meta.warnings).toEqual([expect.stringMatching(new RegExp(`^ai-service failed \\(${code}.*used the rule-based pick$`))]);
      }
    });

    it('reports the source ai-service sends (cache, fallback)', async () => {
      mockDownstream({ ai: async () => json(200, { ...pick, source: 'fallback' }, 'fallback') });
      let body = MealPlanResponseSchema.parse((await mealPlan()).json());
      expect(body.meta.services['ai-service'].source).toBe('fallback');
      expect(body.meta.warnings).toEqual([]);

      mockDownstream({ ai: async () => json(200, pick, 'cache') });
      body = MealPlanResponseSchema.parse((await mealPlan()).json());
      expect(body.meta.services['ai-service'].source).toBe('cache');
    });

    it('rejects an invalid request without calling any service', async () => {
      const fetchMock = mockDownstream();
      const res = await mealPlan({ fridgeItems: [] });
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toMatchObject({ code: 'VALIDATION_ERROR', service: 'gateway' });
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});

describe('gateway product routes (for the web app)', () => {
  it('GET /products/search forwards the search term to food-service', async () => {
    const fetchMock = mockDownstream({ food: async () => json(200, { products: [product] }, 'real') });
    const res = await app.inject({ url: '/products/search?q=greek%20yogurt', headers: { 'x-request-id': 'search-1' } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ products: [product] });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe('http://127.0.0.1:4001/products/search?q=greek%20yogurt');
    expect((init as RequestInit).headers).toMatchObject({ 'x-request-id': 'search-1' });
  });

  it('GET /products/search rejects a too short term without calling food-service', async () => {
    const fetchMock = mockDownstream();
    const res = await app.inject({ url: '/products/search?q=a' });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatchObject({ code: 'VALIDATION_ERROR', service: 'gateway' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('GET /products/:barcode returns the product', async () => {
    mockDownstream();
    const res = await app.inject({ url: '/products/20047559' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(product);
  });

  it('GET /products/:barcode keeps 404 PRODUCT_NOT_FOUND for an unknown barcode', async () => {
    mockDownstream();
    const res = await app.inject({ url: '/products/4006040000003' });
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toMatchObject({ code: 'PRODUCT_NOT_FOUND', service: 'food-service' });
  });

  it('GET /products/:barcode rejects an invalid barcode and names food-service when it is down', async () => {
    mockDownstream({ food: connectionRefused });
    expect((await app.inject({ url: '/products/12ab' })).json().error.code).toBe('VALIDATION_ERROR');
    const res = await app.inject({ url: '/products/20047559' });
    expect(res.statusCode).toBe(503);
    expect(res.json().error).toMatchObject({ code: 'UPSTREAM_UNAVAILABLE', service: 'food-service' });
  });

  it('passes on an Open Food Facts rate limit from food-service', async () => {
    mockDownstream({ food: async () => serviceError(429, 'UPSTREAM_RATE_LIMITED', 'food-service', 'Too many Open Food Facts searches') });
    const res = await app.inject({ url: '/products/search?q=skyr' });
    expect(res.statusCode).toBe(429);
    expect(res.json().error).toMatchObject({ code: 'UPSTREAM_RATE_LIMITED', service: 'food-service' });
  });
});
