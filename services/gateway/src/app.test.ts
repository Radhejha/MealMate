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

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const serviceError = (status: number, code: string, service: string, message: string) =>
  json(status, { error: { code, message, service, requestId: 'x' } });
const productNotFound = () => serviceError(404, 'PRODUCT_NOT_FOUND', 'food-service', 'No product found for barcode 4006040000003');

/** Fake fetch that plays the three downstream services. */
function mockDownstream(overrides: Partial<Record<'recipe' | 'food' | 'ai', () => Promise<Response>>> = {}) {
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.port === '4002') return overrides.recipe ? overrides.recipe() : json(200, { candidates });
    if (url.port === '4001') {
      if (overrides.food) return overrides.food();
      return url.pathname.endsWith('/4006040000003') ? productNotFound() : json(200, product);
    }
    if (url.port === '4003') return overrides.ai ? overrides.ai() : json(200, pick);
    throw new Error(`unexpected call to ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
const pathsCalled = (fetchMock: ReturnType<typeof mockDownstream>) =>
  fetchMock.mock.calls.map(([u]) => new URL(String(u)).pathname);
const bodyOf = (fetchMock: ReturnType<typeof mockDownstream>, i: number) =>
  JSON.parse(String((fetchMock.mock.calls[i]![1] as RequestInit).body));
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
    it('orchestrates recipes -> products -> AI pick and returns a MealPlanResponse', async () => {
      const fetchMock = mockDownstream();
      const res = await mealPlan(request, { 'x-request-id': 'trace-42' });

      expect(res.statusCode).toBe(200);
      const body = MealPlanResponseSchema.parse(res.json());
      expect(body.pick).toEqual(pick);
      expect(body.candidates).toEqual(candidates);
      expect(body.candidates[0]!.imageUrl).toMatch(/^https:/);
      // missing ingredients of the pick, without duplicates
      expect(body.shoppingList).toEqual(['garlic', 'lightly basil leaves']);
      expect(body.message).toBeUndefined();

      // recipes first, then products (both barcodes), then the AI pick
      const calls = pathsCalled(fetchMock);
      expect(calls[0]).toBe('/recipes/search');
      expect(calls.slice(1, 3).sort()).toEqual(['/products/20047559', '/products/4006040000003']);
      expect(calls[3]).toBe('/pick');

      // ingredient names are de-duplicated (rice / Rice)
      expect(bodyOf(fetchMock, 0).ingredients).toEqual(['chicken breast', 'rice', 'greek yogurt', 'mystery jar']);
      // the request id is passed on to every service
      for (const [, init] of fetchMock.mock.calls) {
        expect((init as RequestInit).headers).toMatchObject({ 'x-request-id': 'trace-42' });
      }
      // the unknown barcode is skipped, the known product goes to the AI
      expect(bodyOf(fetchMock, 3).products).toEqual([product]);
    });

    it('returns 200 with an empty plan and a message when no recipe matches', async () => {
      const fetchMock = mockDownstream({ recipe: async () => json(200, { candidates: [] }) });
      const res = await mealPlan();
      expect(res.statusCode).toBe(200);
      expect(MealPlanResponseSchema.parse(res.json())).toEqual({
        pick: null,
        candidates: [],
        shoppingList: [],
        message: NO_RECIPES_MESSAGE,
      });
      expect(pathsCalled(fetchMock)).toEqual(['/recipes/search']);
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

    it('passes on an Open Food Facts problem from food-service', async () => {
      mockDownstream({ food: async () => serviceError(429, 'UPSTREAM_RATE_LIMITED', 'food-service', 'Too many Open Food Facts product requests') });
      const res = await mealPlan();
      expect(res.statusCode).toBe(429);
      expect(res.json().error).toMatchObject({ code: 'UPSTREAM_RATE_LIMITED', service: 'food-service' });
    });

    it('wraps other service errors as UPSTREAM_ERROR', async () => {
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

    it('names food-service when it is down', async () => {
      mockDownstream({ food: connectionRefused });
      const res = await mealPlan();
      expect(res.statusCode).toBe(503);
      expect(res.json().error).toMatchObject({ code: 'UPSTREAM_UNAVAILABLE', service: 'food-service' });
    });

    it('names ai-service when it times out', async () => {
      mockDownstream({ ai: () => Promise.reject(new DOMException('timed out', 'TimeoutError')) });
      const res = await mealPlan();
      expect(res.statusCode).toBe(504);
      expect(res.json().error).toMatchObject({ code: 'UPSTREAM_TIMEOUT', service: 'ai-service' });
    });

    it('rejects answers that break the contract or pick an unknown recipe', async () => {
      mockDownstream({ recipe: async () => json(200, { candidates: [{ id: 'not-a-number' }] }) });
      let res = await mealPlan();
      expect(res.json().error).toMatchObject({ code: 'UPSTREAM_INVALID_RESPONSE', service: 'recipe-service' });

      mockDownstream({ ai: async () => json(200, { ...pick, recipeId: 999 }) });
      res = await mealPlan();
      expect(res.json().error).toMatchObject({ code: 'UPSTREAM_INVALID_RESPONSE', service: 'ai-service' });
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
