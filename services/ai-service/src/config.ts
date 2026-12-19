import { z } from 'zod';
import { baseConfigShape, port } from '@mealmate/service-kit';

export const ConfigSchema = z.object({
  ...baseConfigShape,
  AI_SERVICE_PORT: port(4003),
  // Optional while the service returns placeholder data; become required with the real Gemini calls.
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().optional(),
});
export type Config = z.infer<typeof ConfigSchema>;
