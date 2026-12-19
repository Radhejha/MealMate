import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HealthResponseSchema, MealPlanResponseSchema, isErrorResponse, type MealPlanRequest } from '@mealmate/contracts';
import { buildApp } from './app.js';
import { ConfigSchema } from './config.js';

const config = ConfigSchema.parse({ LOG_LEVEL: 'silent' });
const app = buildApp(config);

const request: MealPlanRequest = {
  fridgeItems: [
    { name: 'chicken breast', quantity: 300, unit: 'g' },
    { name: 'rice' },
    { name: 'skyr', barcode: '4006040000000' },
    { name: 'mystery jar', barcode: '00000000' },
  ],
  goal: { mealType: 'lunch', targetKcal: 600, minProteinG: 45 },
};

const candidates = [
  { id: 1, title: 'Chicken Rice Bowl', kcal: 610, proteinG: 48, usedIngredients: ['chicken breast', 'rice'], missingIngredients: ['soy sauce'] },
  { id: 2, title: 'Egg Fried Rice', kcal: 520, proteinG: 21, usedIngredients: ['rice'], missingIngredients: ['eggs'] },
];
const product = {
  barcode: '4006040000000',
  name: 'Skyr',
  brand: null,
  nutrientsPer100g: { energyKcal: 63, proteinG: 11, carbohydratesG: 4, fatG: 0.2, sugarsG: 4, fiberG: 0, saltG: 0.1 },
  nutriScore: 'a',
};
const pick = { recipeId: 1, why: 'Fits the goal.', tweak: 'Add broccoli.' };

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const notFound = json(404, { error: { code: 'NOT_FOUND', message: 'No product', service: 'food-service', requestId: 'x' } });

/** Fake fetch that plays the three downstream services. */
function mockDownstream(overrides: Partial<Record<'recipe' | 'food' | 'ai', () => Promise<Response>>> = {}) {
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.port === '4002') return overrides.recipe ? overrides.recipe() : json(200, { candidates });
    if (url.port === '4001') {
      if (overrides.food) return overrides.food();
      return url.pathname.endsWith('/00000000') ? notFound.clone() : json(200, product);
    }
    if (url.port === '4003') return overrides.ai ? overrides.ai() : json(200, pick);
    throw new Error(`unexpected call to ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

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
    it('orchestrates recipe-service, food-service and ai-service and returns a MealPlanResponse', async () => {
      const fetchMock = mockDownstream();
      const res = await app.inject({
        method: 'POST',
        url: '/meal-plan',
        payload: request,
        headers: { 'x-request-id': 'trace-42' },
      });

      expect(res.statusCode).toBe(200);
      const body = MealPlanResponseSchema.parse(res.json());
      expect(body.pick.recipeId).toBe(1);
      expect(body.candidates).toHaveLength(2);
      expect(body.shoppingList).toEqual(['soy sauce']);

      // recipes first, then products (both barcodes), then the AI pick
      const calls = fetchMock.mock.calls.map(([u]) => new URL(String(u)).pathname);
      expect(calls[0]).toBe('/recipes/search');
      expect(calls.slice(1, 3).sort()).toEqual(['/products/00000000', '/products/4006040000000']);
      expect(calls[3]).toBe('/pick');

      // the request id is passed on to every service
      for (const [, init] of fetchMock.mock.calls) {
        expect((init as RequestInit).headers).toMatchObject({ 'x-request-id': 'trace-42' });
      }
      // only the known product is sent to the AI
      const aiBody = JSON.parse(String((fetchMock.mock.calls[3]![1] as RequestInit).body));
      expect(aiBody.products).toHaveLength(1);
    });

    it('names recipe-service when it is down', async () => {
      mockDownstream({ recipe: connectionRefused });
      const res = await app.inject({ method: 'POST', url: '/meal-plan', payload: request });
      expect(res.statusCode).toBe(503);
      const body = res.json();
      expect(isErrorResponse(body)).toBe(true);
      expect(body.error).toMatchObject({ code: 'UPSTREAM_UNAVAILABLE', service: 'recipe-service' });
    });

    it('names ai-service when it times out', async () => {
      mockDownstream({ ai: () => Promise.reject(new DOMException('timed out', 'TimeoutError')) });
      const res = await app.inject({ method: 'POST', url: '/meal-plan', payload: request });
      expect(res.statusCode).toBe(504);
      expect(res.json().error).toMatchObject({ code: 'UPSTREAM_TIMEOUT', service: 'ai-service' });
    });

    it('names food-service when it is down', async () => {
      mockDownstream({ food: connectionRefused });
      const res = await app.inject({ method: 'POST', url: '/meal-plan', payload: request });
      expect(res.statusCode).toBe(503);
      expect(res.json().error).toMatchObject({ code: 'UPSTREAM_UNAVAILABLE', service: 'food-service' });
    });

    it('rejects an invalid request without calling any service', async () => {
      const fetchMock = mockDownstream();
      const res = await app.inject({ method: 'POST', url: '/meal-plan', payload: { fridgeItems: [] } });
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toMatchObject({ code: 'VALIDATION_ERROR', service: 'gateway' });
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});
