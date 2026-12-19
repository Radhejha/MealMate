import { describe, expect, it } from 'vitest';
import { AiPickSchema, HealthResponseSchema } from '@mealmate/contracts';
import { buildApp } from './app.js';

const app = buildApp({ LOG_LEVEL: 'silent' });

describe('ai-service', () => {
  it('GET /health answers ok', async () => {
    const res = await app.inject({ url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(HealthResponseSchema.parse(res.json()).service).toBe('ai-service');
  });

  it('POST /pick picks one of the given candidates', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/pick',
      payload: {
        goal: { mealType: 'lunch', targetKcal: 600, minProteinG: 45 },
        fridgeItems: [{ name: 'chicken breast' }],
        candidates: [
          { id: 1, title: 'Low protein', kcal: 600, proteinG: 10, usedIngredients: [], missingIngredients: [] },
          { id: 2, title: 'High protein', kcal: 650, proteinG: 50, usedIngredients: [], missingIngredients: [] },
        ],
      },
    });
    expect(res.statusCode).toBe(200);
    expect(AiPickSchema.parse(res.json()).recipeId).toBe(2);
  });
});
