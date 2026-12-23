import { z } from 'zod';
import { baseConfigShape, externalApiConfigShape, port, timeoutMs } from '@mealmate/service-kit';

export const ConfigSchema = z
  .object({
    ...baseConfigShape,
    ...externalApiConfigShape,
    AI_SERVICE_PORT: port(4003),
    /** "gemini" = real LLM (default), "mock" = rule-based pick with example text (no key needed). */
    AI_SOURCE: z.enum(['gemini', 'mock']).default('gemini'),
    GEMINI_API_KEY: z.string().optional(),
    /** A lite model is enough to choose 1 of a few recipes (ADR 0004, decision 10). */
    GEMINI_MODEL: z.string().min(1).default('gemini-3.5-flash-lite'),
    GEMINI_BASE_URL: z.url().default('https://generativelanguage.googleapis.com'),
    /** Per Gemini call (at most 2 per pick). 2 x this + the backoff must stay below the gateway AI_SERVICE_TIMEOUT_MS (30000). */
    GEMINI_TIMEOUT_MS: timeoutMs(12000),
    /** Wait before the one retry after a Gemini 503 (overloaded). */
    GEMINI_RETRY_BACKOFF_MS: z.coerce.number().int().min(0).max(10000).default(1500),
    /** Max thinking tokens per answer (keeps latency low); -1 = model default. */
    GEMINI_THINKING_BUDGET: z.coerce.number().int().min(-1).max(24576).default(512),
  })
  .superRefine((c, ctx) => {
    if (c.AI_SOURCE === 'gemini' && !c.GEMINI_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['GEMINI_API_KEY'],
        message: 'is required when AI_SOURCE=gemini (put it in .env, or set AI_SOURCE=mock to use the rule-based pick)',
      });
    }
  });
export type Config = z.infer<typeof ConfigSchema>;
