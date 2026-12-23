import { z } from 'zod';
import { baseConfigShape, port } from '@mealmate/service-kit';

const timeoutMs = (def: number) => z.coerce.number().int().min(100).max(120_000).default(def);

export const ConfigSchema = z.object({
  ...baseConfigShape,
  GATEWAY_PORT: port(4000),
  FOOD_SERVICE_URL: z.url().default('http://127.0.0.1:4001'),
  RECIPE_SERVICE_URL: z.url().default('http://127.0.0.1:4002'),
  AI_SERVICE_URL: z.url().default('http://127.0.0.1:4003'),
  /**
   * Timeout for calls to food-service and recipe-service. Larger than their own timeouts for
   * Open Food Facts / Spoonacular (6000 ms), so they can report an external timeout themselves.
   */
  DOWNSTREAM_TIMEOUT_MS: timeoutMs(8000),
  /** AI answers take longer, so ai-service gets its own timeout. */
  AI_SERVICE_TIMEOUT_MS: timeoutMs(30000),
});
export type Config = z.infer<typeof ConfigSchema>;
