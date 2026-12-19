# 0003. Integration of external APIs

- Status: accepted
- Date: 2026-12-19

## Context

recipe-service and food-service now call real external APIs instead of returning placeholder data:

- **Spoonacular** (`GET /recipes/complexSearch`) needs an API key. The free plan has a small daily quota of **50 points**. One search with our parameters costs about 1.4 points.
- **Open Food Facts** (product API v2, and full-text search via `search.openfoodfacts.org`) needs no key. It asks every client to send a descriptive `User-Agent`, and it limits clients to 100 product reads and 10 searches per minute.

External data cannot be trusted. Fields can be missing, values can be strings instead of numbers, and both APIs can be slow, down or rejecting us. The rest of the system (gateway, web app) must see either valid contract data or one clear error. A live demo must also work when the quota is used up or the network is bad.

## Decision

1. **API key only in a header.** The Spoonacular key is sent as `x-api-key`, never as a query parameter. URLs end up in logs, proxies and error messages. The key is read from `.env`, each service receives only its own key (Docker Compose), and `fetchExternal` removes the key from every error message as a second safety net.
2. **Validate, then map.** Every external response is validated with a zod schema in the service (`spoonacular.ts`, `openfoodfacts.ts`) before it is mapped to our contracts. The schemas list only the fields we use: unknown extra fields are ignored, and missing required fields fail with `UPSTREAM_INVALID_RESPONSE` and a message naming the field. Optional data that is missing stays missing. Nutrients become `null`, never `0`. A recipe without calories or protein is skipped and logged.
3. **One error-code mapping for all external failures** (`fetchExternal` in `packages/service-kit`, overridable per API):

   | External situation | Code | HTTP |
   | --- | --- | --- |
   | no answer within the timeout (6 s) | `UPSTREAM_TIMEOUT` | 504 |
   | not reachable, or HTTP 5xx | `UPSTREAM_UNAVAILABLE` | 503 |
   | 401 / 403 (bad key) | `UPSTREAM_AUTH_FAILED` | 502 |
   | 402 (Spoonacular daily quota used up) | `UPSTREAM_QUOTA_EXCEEDED` | 503 |
   | 429, or our own rate limit reached | `UPSTREAM_RATE_LIMITED` | 429 |
   | not JSON, or JSON that fails the schema | `UPSTREAM_INVALID_RESPONSE` | 502 |
   | Open Food Facts "product not found" (HTTP 404 or 200 with `status: 0`) | `PRODUCT_NOT_FOUND` | 404 |

   The gateway passes these codes on unchanged, with the service that reported them, so the web app can show "recipe search quota used up" instead of a generic error. The gateway's own timeout for these services (8 s) is longer than their API timeout (6 s), so the service that knows the cause reports it.
4. **In-memory TTL cache** in each service (`TtlCache`, `CACHE_TTL_SECONDS`, default 600 = 10 minutes). The cache key is the normalised request: ingredients lower-cased and sorted, plus goal parameters. Only successful answers are cached. Open Food Facts "not found" is cached too, because it is a valid answer. Concurrent identical requests share one API call.
5. **Quota and rate-limit protection.**
   - Spoonacular's quota headers (`X-API-Quota-Request`, `-Used`, `-Left`) are logged at info level after every real call, so the remaining quota is visible during development and demos.
   - food-service enforces Open Food Facts' limits on its side with a sliding-window `RateLimiter` (100 product reads, 10 searches per minute). Requests beyond the limit are refused with `429 UPSTREAM_RATE_LIMITED` before calling Open Food Facts.
   - Tests never call the real APIs. They use recorded, trimmed real responses as fixtures (`services/*/test/fixtures/`) and a mocked `fetch`.
6. **Mock fallback.** `RECIPE_SOURCE=spoonacular|mock` and `FOOD_SOURCE=openfoodfacts|mock` switch each service between the real API (default) and the earlier placeholder data. Mock mode needs no key and no network, so the demo still works when the quota is used up. `SPOONACULAR_API_KEY` is required at startup only when `RECIPE_SOURCE=spoonacular`. The service refuses to start with a clear message otherwise.

## Consequences

Good:
- The gateway and web app only ever see contract data or one of a small set of documented error codes.
- A bad key, a used-up quota or a slow API is visible immediately, with the responsible service and API named.
- Repeated demo requests within 10 minutes cost no quota, and the tests cost none.
- The demo can switch to mock data with one setting.

Harder:
- The in-memory cache is per process. It is lost on restart and not shared between instances. That is acceptable for one instance per service. A shared cache (e.g. Redis) would be a later decision.
- Cached recipe results can be up to 10 minutes old. That is acceptable for recipes and product data, which rarely change.
- The fixtures are snapshots. If Spoonacular or Open Food Facts change their format, the tests keep passing while the live service fails with `UPSTREAM_INVALID_RESPONSE`. The live check in the docs catches this.
- The Open Food Facts search uses the newer `search.openfoodfacts.org` API. It is faster than the old `cgi/search.pl` but returns brands as tags (`xx:arla`), which the mapping has to clean up.

Alternatives considered:
- **Key as `?apiKey=` query parameter** (Spoonacular allows both): rejected, because the key would end up in URLs and logs.
- **Pass external errors through as one generic `UPSTREAM_ERROR`:** simpler, but the user and developer could not tell a bad key from a used-up quota.
- **No cache, rely on the quota:** with 50 points a day, a few demo runs would use it up.
- **Throw on a missing nutrient value or a recipe without calories:** too strict for Open Food Facts data, which is often incomplete. `null` values and skipping single recipes keep the rest usable.

## AI involvement

The requirements were given in my prompt: key in the header, zod validation, the list of error codes, the 10-minute cache, the mock switch, quota logging, fixtures instead of real calls in tests, and a limit of 5 real Spoonacular calls for the live check.

Claude Code looked at the real responses before writing the schemas:
- Open Food Facts was probed freely.
- Spoonacular was recorded with exactly one call, which showed that `includeIngredients` behaves as "should use", not "must use".

Claude found that Open Food Facts answers "product not found" with HTTP 404, but an invalid barcode with HTTP 200 and `status: 0`, and handled both. Claude also proposed the shared `fetchExternal` / `TtlCache` / `RateLimiter` helpers, passing the error codes on through the gateway, the 6 s / 8 s timeout order, caching "not found" answers, the client-side Open Food Facts rate limit, and the 120 % calorie limit when no `maxKcal` is given.
