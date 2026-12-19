import { describe, expect, it } from 'vitest';
import { HealthResponseSchema, RecipeSearchResponseSchema } from '@mealmate/contracts';
import { buildApp } from './app.js';

const app = buildApp({ LOG_LEVEL: 'silent' });

describe('recipe-service', () => {
  it('GET /health answers ok', async () => {
    const res = await app.inject({ url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(HealthResponseSchema.parse(res.json()).service).toBe('recipe-service');
  });

  it('POST /recipes/search returns candidates matching the contract', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/recipes/search',
      payload: { ingredients: ['chicken breast', 'rice'], goal: { mealType: 'lunch', targetKcal: 600, minProteinG: 45 } },
    });
    expect(res.statusCode).toBe(200);
    expect(RecipeSearchResponseSchema.parse(res.json()).candidates.length).toBeGreaterThan(0);
  });

  it('rejects a request without ingredients', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/recipes/search',
      payload: { ingredients: [], goal: { mealType: 'lunch', targetKcal: 600 } },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_ERROR');
  });
});
