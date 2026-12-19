import { describe, expect, it } from 'vitest';
import { HealthResponseSchema, ProductSchema } from '@mealmate/contracts';
import { buildApp, UNKNOWN_BARCODE } from './app.js';

const app = buildApp({ LOG_LEVEL: 'silent' });

describe('food-service', () => {
  it('GET /health answers ok', async () => {
    const res = await app.inject({ url: '/health' });
    expect(res.statusCode).toBe(200);
    const body = HealthResponseSchema.parse(res.json());
    expect(body.service).toBe('food-service');
  });

  it('GET /products/:barcode returns a product matching the contract', async () => {
    const res = await app.inject({ url: '/products/3017620422003' });
    expect(res.statusCode).toBe(200);
    expect(ProductSchema.parse(res.json()).barcode).toBe('3017620422003');
  });

  it('rejects an invalid barcode and answers 404 for an unknown one', async () => {
    expect((await app.inject({ url: '/products/abc' })).json().error.code).toBe('VALIDATION_ERROR');
    expect((await app.inject({ url: `/products/${UNKNOWN_BARCODE}` })).statusCode).toBe(404);
  });
});
