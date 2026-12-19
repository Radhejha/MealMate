import { ProductParamsSchema, ProductResponseSchema, type Product } from '@mealmate/contracts';
import { AppError, createService, parseInput, parseOutput, readPackageVersion } from '@mealmate/service-kit';
import type { Config } from './config.js';

export const SERVICE = 'food-service' as const;
const VERSION = readPackageVersion(import.meta.url);

/** Barcode that always answers 404, to try out the "product not found" path. */
export const UNKNOWN_BARCODE = '00000000';

// PLACEHOLDER: fixed example data until Open Food Facts is wired in.
function exampleProduct(barcode: string): Product {
  return {
    barcode,
    name: 'Skyr Natural',
    brand: 'Example Dairy',
    nutrientsPer100g: {
      energyKcal: 63,
      proteinG: 11,
      carbohydratesG: 4,
      fatG: 0.2,
      sugarsG: 4,
      fiberG: 0,
      saltG: 0.1,
    },
    nutriScore: 'a',
  };
}

export function buildApp(config: Pick<Config, 'LOG_LEVEL'> & Partial<Pick<Config, 'LOG_PRETTY'>>) {
  const app = createService({ service: SERVICE, version: VERSION, logLevel: config.LOG_LEVEL, pretty: config.LOG_PRETTY });

  app.get('/products/:barcode', async (request) => {
    const { barcode } = parseInput(ProductParamsSchema, request.params, 'path parameters');
    if (barcode === UNKNOWN_BARCODE) {
      throw new AppError('NOT_FOUND', `No product found for barcode ${barcode}`);
    }
    return parseOutput(ProductResponseSchema, exampleProduct(barcode));
  });

  return app;
}
