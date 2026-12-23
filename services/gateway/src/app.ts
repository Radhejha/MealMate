import {
  DATA_SOURCE_HEADER,
  DataSourceSchema,
  MealPlanRequestSchema,
  MealPlanResponseSchema,
  PickResponseSchema,
  ProductParamsSchema,
  ProductResponseSchema,
  ProductSearchQuerySchema,
  ProductSearchResponseSchema,
  RecipeSearchResponseSchema,
  ruleBasedPick,
  type AiPick,
  type DataSource,
  type MealPlanMeta,
  type MealPlanResponse,
  type Product,
  type ServiceCallMeta,
} from '@mealmate/contracts';
import {
  AppError,
  callService,
  callServiceDetailed,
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

const notCalled = (): ServiceCallMeta => ({ called: false, durationMs: null, source: null, calls: 0 });
const sourceOf = (headers: Headers): DataSource | null =>
  DataSourceSchema.safeParse(headers.get(DATA_SOURCE_HEADER)).data ?? null;
const describeError = (err: unknown) =>
  err instanceof AppError
    ? `${err.code}${err.upstreamCode && err.upstreamCode !== err.code ? `/${err.upstreamCode}` : ''}: ${err.message}`
    : String(err);

/** One source for several food-service calls: mock if any mock, else real if any real call, else cache. */
function combineSources(sources: (DataSource | null)[]): DataSource | null {
  const known = sources.filter((s): s is DataSource => s !== null);
  if (known.length === 0) return null;
  if (known.includes('mock')) return 'mock';
  if (known.includes('real')) return 'real';
  return 'cache';
}

interface ProductResult {
  product: Product | null;
  durationMs: number | null;
  source: DataSource | null;
}

export function buildApp(config: Config) {
  const app = createService({ service: SERVICE, version: VERSION, logLevel: config.LOG_LEVEL, pretty: config.LOG_PRETTY });

  /**
   * POST /meal-plan (see ADR 0005)
   * 1. in parallel: recipe-service (candidates) and food-service (one call per scanned barcode)
   * 2. ai-service: pick one candidate, explain it and suggest a tweak
   * Degradation:
   *  - recipe-service fails -> its error (nothing useful can be planned without recipes)
   *  - food-service fails   -> plan without that product's data, warning in meta (unknown barcode: info only)
   *  - ai-service fails     -> rule-based pick with source "fallback", warning in meta
   *  - no recipes           -> 200 with an empty list, pick null and a message (ai-service is not called)
   * The shopping list is what the picked recipe is missing.
   */
  app.post('/meal-plan', async (request): Promise<MealPlanResponse> => {
    const started = performance.now();
    const { fridgeItems, goal } = parseInput(MealPlanRequestSchema, request.body, 'request body');
    const requestId = request.id;
    const warnings: string[] = [];
    const services: MealPlanMeta['services'] = {
      'recipe-service': notCalled(),
      'food-service': notCalled(),
      'ai-service': notCalled(),
    };
    const meta = (): MealPlanMeta => ({ requestId, durationMs: Math.round(performance.now() - started), services, warnings });

    // --- 1. recipes and products in parallel (both only need the request) ---
    const recipesCall = callServiceDetailed({
      service: 'recipe-service',
      baseUrl: config.RECIPE_SERVICE_URL,
      path: '/recipes/search',
      body: { ingredients: unique(fridgeItems.map((i) => i.name)), goal },
      requestId,
      timeoutMs: config.DOWNSTREAM_TIMEOUT_MS,
      responseSchema: RecipeSearchResponseSchema,
    });

    const barcodes = [...new Set(fridgeItems.flatMap((i) => (i.barcode ? [i.barcode] : [])))];
    // Never rejects: each failure becomes null plus a log line (and a warning unless "not found").
    const productsCall: Promise<ProductResult[]> = Promise.all(
      barcodes.map(async (barcode): Promise<ProductResult> => {
        try {
          const r = await callServiceDetailed({
            service: 'food-service',
            baseUrl: config.FOOD_SERVICE_URL,
            path: `/products/${barcode}`,
            requestId,
            timeoutMs: config.DOWNSTREAM_TIMEOUT_MS,
            responseSchema: ProductResponseSchema,
          });
          return { product: r.data, durationMs: r.durationMs, source: sourceOf(r.headers) };
        } catch (err) {
          if (err instanceof AppError && err.upstreamCode === 'PRODUCT_NOT_FOUND') {
            // An unknown barcode is normal, not a degradation: plan without its nutrition data.
            request.log.info({ barcode }, 'product not found, skipping');
          } else {
            request.log.warn(
              { barcode, code: err instanceof AppError ? err.code : undefined },
              `food-service failed for ${barcode}, planning without it: ${describeError(err)}`,
            );
            warnings.push(`food-service failed for barcode ${barcode} (${describeError(err)}); planned without its product data`);
          }
          return { product: null, durationMs: null, source: null };
        }
      }),
    );

    let recipes;
    try {
      recipes = await recipesCall;
    } catch (err) {
      await productsCall; // let the parallel calls finish (they never reject) before answering
      throw err;
    }
    const { candidates } = recipes.data;
    services['recipe-service'] = { called: true, durationMs: recipes.durationMs, source: sourceOf(recipes.headers), calls: 1 };

    const productResults = await productsCall;
    const products = productResults.flatMap((r) => (r.product ? [r.product] : []));
    if (barcodes.length > 0) {
      const durations = productResults.flatMap((r) => (r.durationMs === null ? [] : [r.durationMs]));
      services['food-service'] = {
        called: true,
        durationMs: durations.length ? Math.max(...durations) : null,
        source: combineSources(productResults.map((r) => r.source)),
        calls: barcodes.length,
      };
    }

    if (candidates.length === 0) {
      request.log.info('no recipes found, returning an empty plan');
      return parseOutput(MealPlanResponseSchema, {
        pick: null,
        candidates: [],
        shoppingList: [],
        products,
        message: NO_RECIPES_MESSAGE,
        meta: meta(),
      });
    }

    // --- 2. AI pick, with the rule-based pick as fallback ---
    let pick: AiPick;
    const aiStarted = performance.now();
    try {
      const r = await callServiceDetailed({
        service: 'ai-service',
        baseUrl: config.AI_SERVICE_URL,
        path: '/pick',
        body: { goal, fridgeItems, candidates, products },
        requestId,
        timeoutMs: config.AI_SERVICE_TIMEOUT_MS,
        responseSchema: PickResponseSchema,
      });
      if (!candidates.some((c) => c.id === r.data.recipeId)) {
        throw new AppError(
          'UPSTREAM_INVALID_RESPONSE',
          `ai-service picked recipe ${r.data.recipeId}, which is not one of the candidates`,
          { service: 'ai-service' },
        );
      }
      pick = r.data;
      services['ai-service'] = { called: true, durationMs: r.durationMs, source: sourceOf(r.headers), calls: 1 };
    } catch (err) {
      pick = ruleBasedPick(goal, candidates, 'fallback');
      services['ai-service'] = { called: true, durationMs: Math.round(performance.now() - aiStarted), source: 'fallback', calls: 1 };
      warnings.push(`ai-service failed (${describeError(err)}); used the rule-based pick`);
      request.log.warn(
        { code: err instanceof AppError ? err.code : undefined, failingService: err instanceof AppError ? err.service : undefined },
        `ai-service failed, using the rule-based pick: ${describeError(err)}`,
      );
    }

    const picked = candidates.find((c) => c.id === pick.recipeId)!;
    return parseOutput(MealPlanResponseSchema, {
      pick,
      candidates,
      shoppingList: unique(picked.missingIngredients),
      products,
      meta: meta(),
    });
  });

  // --- product routes for the web app (ADR 0006): the web app talks only to the gateway ---

  /** GET /products/search?q= -> food-service (Open Food Facts search, max 5). */
  app.get('/products/search', async (request) => {
    const { q } = parseInput(ProductSearchQuerySchema, request.query, 'query');
    const result = await callService({
      service: 'food-service',
      baseUrl: config.FOOD_SERVICE_URL,
      path: `/products/search?q=${encodeURIComponent(q)}`,
      requestId: request.id,
      timeoutMs: config.DOWNSTREAM_TIMEOUT_MS,
      responseSchema: ProductSearchResponseSchema,
    });
    return parseOutput(ProductSearchResponseSchema, result);
  });

  /** GET /products/:barcode -> food-service. An unknown barcode stays 404 PRODUCT_NOT_FOUND. */
  app.get('/products/:barcode', async (request) => {
    const { barcode } = parseInput(ProductParamsSchema, request.params, 'path parameters');
    try {
      const product = await callService({
        service: 'food-service',
        baseUrl: config.FOOD_SERVICE_URL,
        path: `/products/${barcode}`,
        requestId: request.id,
        timeoutMs: config.DOWNSTREAM_TIMEOUT_MS,
        responseSchema: ProductResponseSchema,
      });
      return parseOutput(ProductResponseSchema, product);
    } catch (err) {
      if (err instanceof AppError && err.upstreamCode === 'PRODUCT_NOT_FOUND') {
        throw new AppError('PRODUCT_NOT_FOUND', `No product found for barcode ${barcode}`, { service: 'food-service' });
      }
      throw err;
    }
  });

  return app;
}
