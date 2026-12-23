import {
  DATA_SOURCE_HEADER,
  ProductParamsSchema,
  ProductResponseSchema,
  ProductSearchQuerySchema,
  ProductSearchResponseSchema,
  type Product,
} from '@mealmate/contracts';
import {
  AppError,
  createService,
  parseInput,
  parseOutput,
  RateLimiter,
  readPackageVersion,
  TtlCache,
} from '@mealmate/service-kit';
import type { Config } from './config.js';
import { EXAMPLE_SEARCH_RESULTS, exampleProduct, UNKNOWN_BARCODE } from './mock.js';
import { createOpenFoodFactsClient } from './openfoodfacts.js';

export const SERVICE = 'food-service' as const;
export { UNKNOWN_BARCODE };
const VERSION = readPackageVersion(import.meta.url);

const notFound = (barcode: string) =>
  new AppError('PRODUCT_NOT_FOUND', `No product found for barcode ${barcode}`);

function rateLimited(limiter: RateLimiter, what: string): AppError {
  const seconds = Math.ceil(limiter.retryAfterMs() / 1000);
  return new AppError(
    'UPSTREAM_RATE_LIMITED',
    `Too many Open Food Facts ${what} (max ${limiter.limit} per minute); try again in ${seconds} s`,
  );
}

export function buildApp(config: Config) {
  const app = createService({ service: SERVICE, version: VERSION, logLevel: config.LOG_LEVEL, pretty: config.LOG_PRETTY });

  const off =
    config.FOOD_SOURCE === 'openfoodfacts'
      ? createOpenFoodFactsClient({
          baseUrl: config.OFF_BASE_URL,
          searchUrl: config.OFF_SEARCH_URL,
          userAgent: config.OFF_USER_AGENT,
          timeoutMs: config.OFF_TIMEOUT_MS,
        })
      : null;
  const ttlMs = config.CACHE_TTL_SECONDS * 1000;
  // "not found" is cached too (as null), so unknown barcodes do not use up the rate limit.
  const productCache = new TtlCache<Product | null>(ttlMs, 1000);
  const searchCache = new TtlCache<Product[]>(ttlMs, 500);
  const productLimiter = new RateLimiter(config.OFF_PRODUCT_RATE_LIMIT_PER_MIN, 60_000);
  const searchLimiter = new RateLimiter(config.OFF_SEARCH_RATE_LIMIT_PER_MIN, 60_000);

  app.log.info(
    { source: config.FOOD_SOURCE, cacheTtlSeconds: config.CACHE_TTL_SECONDS },
    config.FOOD_SOURCE === 'mock' ? 'FOOD_SOURCE=mock: returning example data' : 'using Open Food Facts',
  );

  // Registered before /products/:barcode; Fastify prefers the static route anyway.
  app.get('/products/search', async (request, reply) => {
    const { q } = parseInput(ProductSearchQuerySchema, request.query, 'query');
    if (!off) {
      reply.header(DATA_SOURCE_HEADER, 'mock');
      return parseOutput(ProductSearchResponseSchema, { products: EXAMPLE_SEARCH_RESULTS });
    }
    const key = q.toLowerCase();
    const { value: products, cached } = await searchCache.getOrLoad(key, async () => {
      if (!searchLimiter.tryAcquire()) throw rateLimited(searchLimiter, 'searches');
      return off.search(q);
    });
    request.log.info({ q, results: products.length, cached }, cached ? 'search served from cache' : 'searched Open Food Facts');
    reply.header(DATA_SOURCE_HEADER, cached ? 'cache' : 'real');
    return parseOutput(ProductSearchResponseSchema, { products });
  });

  app.get('/products/:barcode', async (request, reply) => {
    const { barcode } = parseInput(ProductParamsSchema, request.params, 'path parameters');
    if (!off) {
      reply.header(DATA_SOURCE_HEADER, 'mock');
      if (barcode === UNKNOWN_BARCODE) throw notFound(barcode);
      return parseOutput(ProductResponseSchema, exampleProduct(barcode));
    }
    const { value: product, cached } = await productCache.getOrLoad(barcode, async () => {
      if (!productLimiter.tryAcquire()) throw rateLimited(productLimiter, 'product requests');
      return off.getProduct(barcode);
    });
    request.log.info({ barcode, found: product !== null, cached }, cached ? 'product served from cache' : 'looked up Open Food Facts');
    reply.header(DATA_SOURCE_HEADER, cached ? 'cache' : 'real');
    if (!product) throw notFound(barcode);
    return parseOutput(ProductResponseSchema, product);
  });

  return app;
}
