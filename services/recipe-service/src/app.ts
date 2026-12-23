import {
  DATA_SOURCE_HEADER,
  RecipeSearchRequestSchema,
  RecipeSearchResponseSchema,
  type RecipeCandidate,
} from '@mealmate/contracts';
import { createService, parseInput, parseOutput, readPackageVersion, TtlCache } from '@mealmate/service-kit';
import type { Config } from './config.js';
import { EXAMPLE_CANDIDATES } from './mock.js';
import { buildQuery, createSpoonacularClient } from './spoonacular.js';

export const SERVICE = 'recipe-service' as const;
const VERSION = readPackageVersion(import.meta.url);

export function buildApp(config: Config) {
  const app = createService({ service: SERVICE, version: VERSION, logLevel: config.LOG_LEVEL, pretty: config.LOG_PRETTY });

  const spoonacular =
    config.RECIPE_SOURCE === 'spoonacular' && config.SPOONACULAR_API_KEY
      ? createSpoonacularClient({
          apiKey: config.SPOONACULAR_API_KEY,
          baseUrl: config.SPOONACULAR_BASE_URL,
          timeoutMs: config.SPOONACULAR_TIMEOUT_MS,
        })
      : null;
  const cache = new TtlCache<RecipeCandidate[]>(config.CACHE_TTL_SECONDS * 1000);

  app.log.info(
    { source: config.RECIPE_SOURCE, cacheTtlSeconds: config.CACHE_TTL_SECONDS },
    config.RECIPE_SOURCE === 'mock' ? 'RECIPE_SOURCE=mock: returning example data' : 'using Spoonacular',
  );

  app.post('/recipes/search', async (request, reply) => {
    const input = parseInput(RecipeSearchRequestSchema, request.body, 'request body');

    if (!spoonacular) {
      reply.header(DATA_SOURCE_HEADER, 'mock');
      return parseOutput(RecipeSearchResponseSchema, { candidates: EXAMPLE_CANDIDATES.slice(0, input.number) });
    }

    const query = buildQuery(input);
    const { value: candidates, cached } = await cache.getOrLoad(JSON.stringify(query), async () => {
      const result = await spoonacular.search(query);
      request.log.info(
        {
          quotaRequest: result.quota.request,
          quotaUsed: result.quota.used,
          quotaLeft: result.quota.left,
          results: result.candidates.length,
          totalResults: result.totalResults,
        },
        `Spoonacular quota: used ${result.quota.used ?? '?'}, left ${result.quota.left ?? '?'}`,
      );
      if (result.skipped > 0) request.log.warn({ skipped: result.skipped }, 'skipped recipes without calories or protein');
      return result.candidates;
    });
    if (cached) request.log.info({ results: candidates.length }, 'served from cache (no Spoonacular call)');
    reply.header(DATA_SOURCE_HEADER, cached ? 'cache' : 'real');

    return parseOutput(RecipeSearchResponseSchema, { candidates });
  });

  return app;
}
