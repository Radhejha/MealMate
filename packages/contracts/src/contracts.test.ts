import { describe, expect, it } from 'vitest';
import {
  createErrorResponse,
  HTTP_STATUS_BY_CODE,
  isErrorResponse,
  MealGoalSchema,
  MealPlanRequestSchema,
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
