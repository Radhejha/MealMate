import {
  MealPlanRequestSchema,
  MealPlanResponseSchema,
  PickResponseSchema,
  ProductResponseSchema,
  RecipeSearchResponseSchema,
  type MealPlanResponse,
  type Product,
} from '@mealmate/contracts';
import {
  AppError,
  callService,
  createService,
  parseInput,
  parseOutput,
  readPackageVersion,
} from '@mealmate/service-kit';
import type { Config } from './config.js';

export const SERVICE = 'gateway' as const;

export const NO_RECIPES_MESSAGE =
  'No recipes found for these fridge items and this goal. Try fewer or more common ingredients, a higher calorie limit or a lower protein minimum.';

/** Case-insensitive de-duplication that keeps the first spelling. */
function unique(names: string[]): string[] {
  const seen = new Set<string>();
  return names.filter((n) => {
    const key = n.trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
const VERSION = readPackageVersion(import.meta.url);

export function buildApp(config: Config) {
  const app = createService({ service: SERVICE, version: VERSION, logLevel: config.LOG_LEVEL, pretty: config.LOG_PRETTY });

  /**
   * POST /meal-plan
   * 1. recipe-service: candidates for the fridge items and the goal
   * 2. food-service: product data for every scanned item (unknown barcodes are skipped)
   * 3. ai-service: pick one candidate, explain it and suggest a tweak
   * The shopping list is what the picked recipe is missing.
   * No recipes -> 200 with an empty list, pick null and a message (food-service and ai-service are not called).
   */
  app.post('/meal-plan', async (request): Promise<MealPlanResponse> => {
    const { fridgeItems, goal } = parseInput(MealPlanRequestSchema, request.body, 'request body');
    const requestId = request.id;

    const { candidates } = await callService({
      service: 'recipe-service',
      baseUrl: config.RECIPE_SERVICE_URL,
      path: '/recipes/search',
      body: { ingredients: unique(fridgeItems.map((i) => i.name)), goal },
      requestId,
      timeoutMs: config.DOWNSTREAM_TIMEOUT_MS,
      responseSchema: RecipeSearchResponseSchema,
    });
    if (candidates.length === 0) {
      request.log.info('no recipes found, returning an empty plan');
      return parseOutput(MealPlanResponseSchema, { pick: null, candidates: [], shoppingList: [], message: NO_RECIPES_MESSAGE });
    }

    const barcodes = [...new Set(fridgeItems.flatMap((i) => (i.barcode ? [i.barcode] : [])))];
    const products = (
      await Promise.all(
        barcodes.map(async (barcode): Promise<Product | null> => {
          try {
            return await callService({
              service: 'food-service',
              baseUrl: config.FOOD_SERVICE_URL,
              path: `/products/${barcode}`,
              requestId,
              timeoutMs: config.DOWNSTREAM_TIMEOUT_MS,
              responseSchema: ProductResponseSchema,
            });
          } catch (err) {
            // An unknown barcode is not fatal: plan without that product's nutrition data.
            if (err instanceof AppError && err.upstreamCode === 'PRODUCT_NOT_FOUND') {
              request.log.info({ barcode }, 'product not found, skipping');
              return null;
            }
            throw err;
          }
        }),
      )
    ).filter((p): p is Product => p !== null);

    const pick = await callService({
      service: 'ai-service',
      baseUrl: config.AI_SERVICE_URL,
      path: '/pick',
      body: { goal, fridgeItems, candidates, products },
      requestId,
      timeoutMs: config.AI_SERVICE_TIMEOUT_MS,
      responseSchema: PickResponseSchema,
    });

    const picked = candidates.find((c) => c.id === pick.recipeId);
    if (!picked) {
      throw new AppError('UPSTREAM_INVALID_RESPONSE', `ai-service picked recipe ${pick.recipeId}, which is not one of the candidates`, {
        service: 'ai-service',
      });
    }

    return parseOutput(MealPlanResponseSchema, {
      pick,
      candidates,
      shoppingList: unique(picked.missingIngredients),
    });
  });

  return app;
}
