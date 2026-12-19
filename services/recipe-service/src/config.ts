import { z } from 'zod';
import { baseConfigShape, externalApiConfigShape, port, timeoutMs } from '@mealmate/service-kit';

export const ConfigSchema = z
  .object({
    ...baseConfigShape,
    ...externalApiConfigShape,
    RECIPE_SERVICE_PORT: port(4002),
    /** "spoonacular" = real API (default), "mock" = fixed example data (demo fallback, no key needed). */
    RECIPE_SOURCE: z.enum(['spoonacular', 'mock']).default('spoonacular'),
    SPOONACULAR_API_KEY: z.string().optional(),
    SPOONACULAR_BASE_URL: z.url().default('https://api.spoonacular.com'),
    /** Must stay below the gateway's DOWNSTREAM_TIMEOUT_MS, so this service can report the timeout itself. */
    SPOONACULAR_TIMEOUT_MS: timeoutMs(6000),
  })
  .superRefine((c, ctx) => {
    if (c.RECIPE_SOURCE === 'spoonacular' && !c.SPOONACULAR_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['SPOONACULAR_API_KEY'],
        message: 'is required when RECIPE_SOURCE=spoonacular (put it in .env, or set RECIPE_SOURCE=mock to use example data)',
      });
    }
  });
export type Config = z.infer<typeof ConfigSchema>;
