import { z } from 'zod';
import { baseConfigShape, port } from '@mealmate/service-kit';

export const ConfigSchema = z.object({
  ...baseConfigShape,
  RECIPE_SERVICE_PORT: port(4002),
  // Optional while the service returns placeholder data; becomes required with the real Spoonacular calls.
  SPOONACULAR_API_KEY: z.string().optional(),
});
export type Config = z.infer<typeof ConfigSchema>;
