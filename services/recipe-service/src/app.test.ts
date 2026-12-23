import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HealthResponseSchema, RecipeSearchResponseSchema } from '@mealmate/contracts';
import { ConfigError, loadConfig } from '@mealmate/service-kit';
import { buildApp } from './app.js';
import { ConfigSchema } from './config.js';
import { EXAMPLE_CANDIDATES } from './mock.js';

// Recorded real response of GET /recipes/complexSearch (2026-12-19, trimmed). Tests never call the real API.
const fixture = JSON.parse(
  fs.readFileSync(new URL('../test/fixtures/spoonacular-complexsearch.json', import.meta.url), 'utf8'),
) as { body: { results: unknown[] } };

const FAKE_KEY = 'test-key-0123456789abcdef';
const config = (env: Record<string, string> = {}) =>
  ConfigSchema.parse({ LOG_LEVEL: 'silent', SPOONACULAR_API_KEY: FAKE_KEY, ...env });

const searchBody = {
  ingredients: ['Chicken breast', 'rice', 'broccoli', 'skyr'],
  goal: { mealType: 'lunch', targetKcal: 600, maxKcal: 700, minProteinG: 45 },
};
const search = (app: ReturnType<typeof buildApp>, payload: unknown = searchBody) =>
  app.inject({ method: 'POST', url: '/recipes/search', payload });

const spoonacularReply = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
const quotaHeaders = { 'X-API-Quota-Request': '1.43', 'X-API-Quota-Used': '1.43', 'X-API-Quota-Left': '48.58' };

let fetchMock: ReturnType<typeof vi.fn>;
const mockSpoonacular = (impl: () => Promise<Response>) => {
  fetchMock = vi.fn(impl);
  vi.stubGlobal('fetch', fetchMock);
};

beforeEach(() => mockSpoonacular(async () => spoonacularReply(200, fixture.body, quotaHeaders)));
afterEach(() => vi.unstubAllGlobals());

describe('recipe-service', () => {
  it('GET /health answers ok', async () => {
    const res = await buildApp(config()).inject({ url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(HealthResponseSchema.parse(res.json()).service).toBe('recipe-service');
  });

  describe('RECIPE_SOURCE=spoonacular', () => {
    it('calls complexSearch with the goal, the key in a header, and maps the results', async () => {
      const res = await search(buildApp(config()));
      expect(res.statusCode).toBe(200);
      const { candidates } = RecipeSearchResponseSchema.parse(res.json());

      expect(candidates).toHaveLength(5);
      expect(candidates[0]).toEqual({
        id: 634434,
        title: 'Basil Marinated Grilled Chicken',
        kcal: 309,
        proteinG: 48.3,
        usedIngredients: ['chicken breasts'],
        missingIngredients: ['garlic', 'lightly basil leaves'],
        imageUrl: 'https://img.spoonacular.com/recipes/634434-312x231.jpg',
        sourceUrl: 'https://www.foodista.com/recipe/6FPGHLSQ/basil-marinated-grilled-chicken',
        readyInMinutes: 45,
        servings: 8,
      });

      const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
      expect(url.origin + url.pathname).toBe('https://api.spoonacular.com/recipes/complexSearch');
      expect(Object.fromEntries(url.searchParams)).toEqual({
        includeIngredients: 'broccoli,chicken breast,rice,skyr',
        type: 'main course',
        maxCalories: '700',
        minProtein: '45',
        number: '5',
        sort: 'min-missing-ingredients',
        fillIngredients: 'true',
        addRecipeNutrition: 'true',
      });
      expect(init.headers).toMatchObject({ 'x-api-key': FAKE_KEY });
      expect(url.toString()).not.toContain(FAKE_KEY);
    });

    it('uses 120 % of the target as maxCalories when no maxKcal is given', async () => {
      await search(buildApp(config()), { ingredients: ['eggs'], goal: { mealType: 'breakfast', targetKcal: 400 } });
      const [url] = fetchMock.mock.calls[0] as [URL];
      expect(url.searchParams.get('maxCalories')).toBe('480');
      expect(url.searchParams.get('type')).toBe('breakfast');
      expect(url.searchParams.has('minProtein')).toBe(false);
    });

    it('serves repeated requests from the cache and says so in x-data-source', async () => {
      const app = buildApp(config());
      expect((await search(app)).headers['x-data-source']).toBe('real');
      const again = await search(app, { ...searchBody, ingredients: ['skyr', 'rice', 'broccoli', 'chicken breast'] });
      expect(again.statusCode).toBe(200);
      expect(again.headers['x-data-source']).toBe('cache');
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('calls Spoonacular every time when CACHE_TTL_SECONDS=0', async () => {
      const app = buildApp(config({ CACHE_TTL_SECONDS: '0' }));
      await search(app);
      await search(app);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('skips results without calories or protein', async () => {
      const [first, ...rest] = fixture.body.results as Array<{ nutrition: { nutrients: { name: string }[] } }>;
      const broken = { ...first, nutrition: { nutrients: first!.nutrition.nutrients.filter((n) => n.name !== 'Protein') } };
      mockSpoonacular(async () => spoonacularReply(200, { results: [broken, ...rest] }));
      const { candidates } = (await search(buildApp(config()))).json();
      expect(candidates).toHaveLength(4);
    });

    const failures: [string, () => Promise<Response>, number, string][] = [
      // error bodies as documented by Spoonacular (not recorded, to save quota)
      ['401 bad key', async () => spoonacularReply(401, { status: 'failure', code: 401, message: 'You are not authorized.' }), 502, 'UPSTREAM_AUTH_FAILED'],
      ['402 quota used up', async () => spoonacularReply(402, { status: 'failure', code: 402, message: 'Your daily points limit of 50 has been reached.' }), 503, 'UPSTREAM_QUOTA_EXCEEDED'],
      ['429 rate limit', async () => spoonacularReply(429, { status: 'failure', code: 429 }), 429, 'UPSTREAM_RATE_LIMITED'],
      ['500 server error', async () => spoonacularReply(500, 'Internal Server Error'), 503, 'UPSTREAM_UNAVAILABLE'],
      ['timeout', () => Promise.reject(new DOMException('timed out', 'TimeoutError')), 504, 'UPSTREAM_TIMEOUT'],
      ['network error', () => Promise.reject(new TypeError('fetch failed')), 503, 'UPSTREAM_UNAVAILABLE'],
      ['invalid JSON', async () => spoonacularReply(200, '<html>maintenance</html>'), 502, 'UPSTREAM_INVALID_RESPONSE'],
      ['missing results', async () => spoonacularReply(200, { offset: 0, number: 5 }), 502, 'UPSTREAM_INVALID_RESPONSE'],
      ['result without title', async () => spoonacularReply(200, { results: [{ id: 1, usedIngredients: [], missedIngredients: [], nutrition: { nutrients: [] } }] }), 502, 'UPSTREAM_INVALID_RESPONSE'],
    ];
    for (const [name, impl, status, code] of failures) {
      it(`maps ${name} to ${status} ${code} without leaking the key`, async () => {
        mockSpoonacular(impl);
        const res = await search(buildApp(config()));
        expect(res.statusCode).toBe(status);
        expect(res.json().error).toMatchObject({ code, service: 'recipe-service' });
        expect(res.json().error.message).toContain('Spoonacular');
        expect(res.body).not.toContain(FAKE_KEY);
      });
    }

    it('does not cache failures', async () => {
      const app = buildApp(config());
      mockSpoonacular(async () => spoonacularReply(429, {}));
      expect((await search(app)).statusCode).toBe(429);
      mockSpoonacular(async () => spoonacularReply(200, fixture.body));
      expect((await search(app)).statusCode).toBe(200);
    });
  });

  describe('RECIPE_SOURCE=mock', () => {
    it('returns the example data without calling Spoonacular or needing a key', async () => {
      const app = buildApp(ConfigSchema.parse({ LOG_LEVEL: 'silent', RECIPE_SOURCE: 'mock' }));
      const res = await search(app);
      expect(res.json()).toEqual({ candidates: EXAMPLE_CANDIDATES });
      expect(res.headers['x-data-source']).toBe('mock');
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  it('rejects a request without ingredients', async () => {
    const res = await search(buildApp(config()), { ingredients: [], goal: { mealType: 'lunch', targetKcal: 600 } });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_ERROR');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses to start with RECIPE_SOURCE=spoonacular but no key, with a clear message', () => {
    expect(() => loadConfig('recipe-service', ConfigSchema, {})).toThrow(ConfigError);
    expect(() => loadConfig('recipe-service', ConfigSchema, {})).toThrow(/SPOONACULAR_API_KEY: is required when RECIPE_SOURCE=spoonacular/);
    expect(() => loadConfig('recipe-service', ConfigSchema, { RECIPE_SOURCE: 'mock' })).not.toThrow();
  });
});
