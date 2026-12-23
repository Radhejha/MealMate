# services/gateway

Orchestrator / backend-for-frontend (Fastify). It is the only service the web app talks to, and it owns no external API. Design and reasons: [ADR 0005](../../docs/architecture/decisions/0005-parallel-orchestration-and-graceful-degradation.md).

- Port: `4000` (`GATEWAY_PORT`)
- `GET /health`
- `GET /products/search?q=` and `GET /products/:barcode`: forwarded to food-service, so the web app needs only the gateway (ADR 0006). Errors are passed on, and an unknown barcode stays `404 PRODUCT_NOT_FOUND`.
- `POST /meal-plan` with `MealPlanRequest { fridgeItems, goal }` → `MealPlanResponse { pick, candidates, shoppingList, products, message?, meta }`

**Flow of `POST /meal-plan`:**
1. **In parallel:**
   - recipe-service `POST /recipes/search` with the de-duplicated fridge item names and the goal → candidates from Spoonacular;
   - food-service `GET /products/:barcode` for every unique scanned barcode → Open Food Facts data. Unknown barcodes (`404 PRODUCT_NOT_FOUND`) are skipped.
2. **No candidates** → `200 { pick: null, candidates: [], shoppingList: [], products, message, meta }`. ai-service is not called.
3. ai-service `POST /pick` with goal, fridge items, candidates and products → AI pick from Gemini.
4. The shopping list is the picked recipe's `missingIngredients`, de-duplicated. `products` returns the found Open Food Facts products, so the client can show their nutrition data.

**Graceful degradation:**

| Service fails | Answer |
| --- | --- |
| recipe-service | its error (see below); nothing can be planned without recipes |
| food-service (down, timeout, rate limit, ...) | `200`, planned without that product's data, warning in `meta.warnings` |
| ai-service (down, timeout, bad key, quota, invalid answer, unknown recipe id) | `200` with the rule-based pick (closest to the target kcal within the limits), `pick.source: "fallback"`, warning in `meta.warnings` |

**`meta`** in every plan: `requestId`, total `durationMs`, `warnings`, and for each of `recipe-service`, `food-service` and `ai-service`:
- `called`;
- `durationMs` (for food-service, the longest of the parallel calls);
- `source`: `real`, `cache` or `mock`, read from the service's `x-data-source` header, or `fallback`;
- `calls`.

**Timeouts:** `DOWNSTREAM_TIMEOUT_MS` (default 8000) applies to food-service and recipe-service, and `AI_SERVICE_TIMEOUT_MS` (default 30000) to ai-service.
- 8 s is longer than the services' own 6 s timeouts for Spoonacular and Open Food Facts, so the service that knows the cause reports a slow external API.
- 30 s is longer than ai-service's worst case: 2 Gemini calls of 12 s plus a 1.5 s backoff.

**Errors** (only when recipe-service fails, or the request is invalid): every error uses the shared `ErrorResponse`, and `error.service` names the failing service.

| Situation | Code | HTTP |
| --- | --- | --- |
| recipe-service not reachable | `UPSTREAM_UNAVAILABLE` | 503 |
| recipe-service too slow | `UPSTREAM_TIMEOUT` | 504 |
| recipe-service answered with data that breaks the contract | `UPSTREAM_INVALID_RESPONSE` | 502 |
| Spoonacular problem reported by recipe-service (bad key, quota, rate limit, timeout, invalid data) | passed on unchanged, e.g. `502 UPSTREAM_AUTH_FAILED` from `recipe-service` | as reported |
| any other recipe-service error | `UPSTREAM_ERROR` | 502 |
| invalid request | `VALIDATION_ERROR` | 400 |

Config: `FOOD_SERVICE_URL`, `RECIPE_SERVICE_URL`, `AI_SERVICE_URL` (defaults `http://127.0.0.1:4001`–`4003`), `DOWNSTREAM_TIMEOUT_MS`, `AI_SERVICE_TIMEOUT_MS`.

```bash
npm run dev:gateway
npm test -w @mealmate/gateway    # downstream services are mocked
```
