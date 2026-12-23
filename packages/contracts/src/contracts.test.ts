import { describe, expect, it } from 'vitest';
import {
  AiPickSchema,
  chooseByRule,
  createErrorResponse,
  HTTP_STATUS_BY_CODE,
  isErrorResponse,
  MealGoalSchema,
  MealPlanRequestSchema,
  ruleBasedPick,
} from './index.js';

describe('MealPlanRequestSchema', () => {
  it('accepts a typical request', () => {
    const r = MealPlanRequestSchema.safeParse({
      fridgeItems: [{ name: 'chicken breast', quantity: 300, unit: 'g' }, { name: 'rice' }],
      goal: { mealType: 'lunch', targetKcal: 600, minProteinG: 45 },
    });
    expect(r.success).toBe(true);
  });

  it('rejects an empty fridge', () => {
    const r = MealPlanRequestSchema.safeParse({ fridgeItems: [], goal: { mealType: 'lunch', targetKcal: 600 } });
    expect(r.success).toBe(false);
  });
});

describe('MealGoalSchema', () => {
  it('rejects maxKcal below targetKcal', () => {
    const r = MealGoalSchema.safeParse({ mealType: 'dinner', targetKcal: 700, maxKcal: 500 });
    expect(r.success).toBe(false);
  });
});

describe('createErrorResponse', () => {
  it('creates the shared error format', () => {
    const body = createErrorResponse({
      code: 'UPSTREAM_UNAVAILABLE',
      message: 'recipe-service is not reachable',
      service: 'recipe-service',
      requestId: 'req-1',
    });
    expect(body).toEqual({
      error: { code: 'UPSTREAM_UNAVAILABLE', message: 'recipe-service is not reachable', service: 'recipe-service', requestId: 'req-1' },
    });
    expect(isErrorResponse(body)).toBe(true);
    expect(HTTP_STATUS_BY_CODE[body.error.code]).toBe(503);
  });

  it('refuses an unknown service name', () => {
    expect(() =>
      createErrorResponse({ code: 'INTERNAL_ERROR', message: 'x', service: 'nope' as never, requestId: 'r' }),
    ).toThrow();
  });
});

describe('ruleBasedPick', () => {
  const c = (id: number, kcal: number, proteinG: number, missing = 0) => ({
    id,
    title: `Recipe ${id}`,
    kcal,
    proteinG,
    usedIngredients: [],
    missingIngredients: Array.from({ length: missing }, (_, i) => `x${i}`),
  });
  const goal = { mealType: 'lunch' as const, targetKcal: 600, maxKcal: 700, minProteinG: 45 };

  it('picks the candidate closest to the target within the limits', () => {
    const p = ruleBasedPick(goal, [c(1, 600, 20), c(2, 544, 56), c(3, 671, 57), c(4, 750, 60)], 'fallback', 'pick-v1');
    expect(AiPickSchema.parse(p)).toMatchObject({ recipeId: 2, source: 'fallback', promptVersion: 'pick-v1' });
    expect(p.why).toContain('within your limits');
  });

  it('breaks ties by fewer missing ingredients and still answers if nothing fits', () => {
    expect(chooseByRule(goal, [c(1, 650, 50, 3), c(2, 550, 50, 1)]).id).toBe(2);
    const p = ruleBasedPick(goal, [c(1, 900, 10)], 'mock');
    expect(p).toMatchObject({ recipeId: 1, promptVersion: null });
    expect(p.why).toContain('no recipe meets all your limits');
  });
});
