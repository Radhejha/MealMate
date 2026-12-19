# services/gateway

Orchestrator / backend-for-frontend (Fastify). The only service the web app talks to. It owns no external API.

- Port: `4000` (`GATEWAY_PORT`)
- `GET /health`
- `POST /meal-plan` with `MealPlanRequest { fridgeItems, goal }` → `MealPlanResponse { pick, candidates, shoppingList, message? }`

**Flow of `POST /meal-plan`:**
1. recipe-service `POST /recipes/search` with the de-duplicated fridge item names and the goal → candidates from Spoonacular.
   - **No candidates** → `200 { pick: null, candidates: [], shoppingList: [], message }`. food-service and ai-service are not called.
2. food-service `GET /products/:barcode` for every scanned item, in parallel → Open Food Facts data. Unknown barcodes (`404 PRODUCT_NOT_FOUND`) are skipped.
3. ai-service `POST /pick` with goal, fridge items, candidates and products. The AI pick is still a placeholder.
4. The shopping list is the picked recipe's `missingIngredients`, de-duplicated. If the AI picks a recipe that is not a candidate, the answer is `502 UPSTREAM_INVALID_RESPONSE`.

**Timeouts:** `DOWNSTREAM_TIMEOUT_MS` (default 8000) for food-service and recipe-service, and `AI_SERVICE_TIMEOUT_MS` (default 15000) for ai-service. Both are longer than the services' own 6 s timeouts for Spoonacular and Open Food Facts, so the service that knows the cause reports a slow external API.

**Errors:** every error uses the shared `ErrorResponse`, and `error.service` names the failing service.

| Situation | Code | HTTP |
| --- | --- | --- |
| service not reachable | `UPSTREAM_UNAVAILABLE` | 503 |
| service too slow | `UPSTREAM_TIMEOUT` | 504 |
| service answered with data that breaks the contract | `UPSTREAM_INVALID_RESPONSE` | 502 |
| external-API problem reported by a service (bad key, quota, rate limit, timeout, invalid data) | passed on unchanged, e.g. `502 UPSTREAM_AUTH_FAILED` from `recipe-service` | as reported |
| any other service error | `UPSTREAM_ERROR` | 502 |
| invalid request | `VALIDATION_ERROR` | 400 |

Config: `FOOD_SERVICE_URL`, `RECIPE_SERVICE_URL`, `AI_SERVICE_URL` (defaults `http://127.0.0.1:4001`–`4003`), `DOWNSTREAM_TIMEOUT_MS`, `AI_SERVICE_TIMEOUT_MS`.

```bash
npm run dev:gateway
npm test -w @mealmate/gateway    # downstream services are mocked
```
