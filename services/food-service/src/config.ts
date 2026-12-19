import { z } from 'zod';
import { baseConfigShape, externalApiConfigShape, port, timeoutMs } from '@mealmate/service-kit';

const perMinute = (def: number) => z.coerce.number().int().min(1).max(10_000).default(def);

export const ConfigSchema = z.object({
  ...baseConfigShape,
  ...externalApiConfigShape,
  FOOD_SERVICE_PORT: port(4001),
  /** "openfoodfacts" = real API (default), "mock" = fixed example data (demo fallback, works offline). */
  FOOD_SOURCE: z.enum(['openfoodfacts', 'mock']).default('openfoodfacts'),
  OFF_BASE_URL: z.url().default('https://world.openfoodfacts.org'),
  OFF_SEARCH_URL: z.url().default('https://search.openfoodfacts.org'),
  /** Open Food Facts asks every client to identify itself. No personal data here. */
  OFF_USER_AGENT: z.string().min(3).default('MealMate/0.1 (university student project)'),
  /** Must stay below the gateway's DOWNSTREAM_TIMEOUT_MS, so this service can report the timeout itself. */
  OFF_TIMEOUT_MS: timeoutMs(6000),
  /** Open Food Facts limits: 100 product reads and 10 searches per minute. */
  OFF_PRODUCT_RATE_LIMIT_PER_MIN: perMinute(100),
  OFF_SEARCH_RATE_LIMIT_PER_MIN: perMinute(10),
});
export type Config = z.infer<typeof ConfigSchema>;
