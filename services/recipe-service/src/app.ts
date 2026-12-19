import {
  RecipeSearchRequestSchema,
  RecipeSearchResponseSchema,
  type RecipeCandidate,
} from '@mealmate/contracts';
import { createService, parseInput, parseOutput, readPackageVersion } from '@mealmate/service-kit';
import type { Config } from './config.js';

export const SERVICE = 'recipe-service' as const;
const VERSION = readPackageVersion(import.meta.url);

// PLACEHOLDER: fixed example data until Spoonacular is wired in.
export const EXAMPLE_CANDIDATES: RecipeCandidate[] = [
  {
    id: 715538,
    title: 'Chicken and Rice Bowl with Broccoli',
    kcal: 610,
    proteinG: 48,
    usedIngredients: ['chicken breast', 'rice', 'broccoli'],
    missingIngredients: ['soy sauce', 'sesame seeds'],
  },
  {
    id: 642583,
    title: 'Greek Yogurt Chicken Wrap',
    kcal: 540,
    proteinG: 42,
    usedIngredients: ['chicken breast', 'greek yogurt'],
    missingIngredients: ['tortilla wraps', 'cucumber'],
  },
  {
    id: 716429,
    title: 'Egg Fried Rice',
    kcal: 520,
    proteinG: 21,
    usedIngredients: ['rice', 'eggs'],
    missingIngredients: ['spring onions', 'peas'],
  },
];

export function buildApp(config: Pick<Config, 'LOG_LEVEL'> & Partial<Pick<Config, 'LOG_PRETTY'>>) {
  const app = createService({ service: SERVICE, version: VERSION, logLevel: config.LOG_LEVEL, pretty: config.LOG_PRETTY });

  app.post('/recipes/search', async (request) => {
    const input = parseInput(RecipeSearchRequestSchema, request.body, 'request body');
    request.log.debug({ ingredients: input.ingredients.length, goal: input.goal }, 'recipe search (placeholder)');
    return parseOutput(RecipeSearchResponseSchema, { candidates: EXAMPLE_CANDIDATES });
  });

  return app;
}
