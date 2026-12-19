import { z } from 'zod';
import { baseConfigShape, port } from '@mealmate/service-kit';

export const ConfigSchema = z.object({
  ...baseConfigShape,
  FOOD_SERVICE_PORT: port(4001),
});
export type Config = z.infer<typeof ConfigSchema>;
