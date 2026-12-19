# services/gateway

Orchestrator / backend-for-frontend (Fastify). The only service the web app talks to. It owns no external API.

- Port: `4000` (`GATEWAY_PORT`)
- `GET /health`
- `POST /meal-plan` with `MealPlanRequest { fridgeItems, goal }` → `MealPlanResponse { pick, candidates, shoppingList }`

**Flow of `POST /meal-plan`:**
1. recipe-service `POST /recipes/search`: candidates for the fridge item names and the goal
2. food-service `GET /products/:barcode` for every scanned item, in parallel. Unknown barcodes (404) are skipped.
3. ai-service `POST /pick` with goal, fridge items, candidates and products
4. The shopping list is the picked recipe's `missingIngredients`.

Every call has a timeout (`DOWNSTREAM_TIMEOUT_MS`, default 5000; `AI_SERVICE_TIMEOUT_MS`, default 15000) and passes on `x-request-id`. If a service is down or too slow, the gateway answers with the shared `ErrorResponse`, and `error.service` names the failing service (`503 UPSTREAM_UNAVAILABLE`, `504 UPSTREAM_TIMEOUT`, `502 UPSTREAM_ERROR`).

Config: `FOOD_SERVICE_URL`, `RECIPE_SERVICE_URL`, `AI_SERVICE_URL` (defaults `http://127.0.0.1:4001`–`4003`).

```bash
npm run dev -w @mealmate/gateway
npm test -w @mealmate/gateway    # downstream services are mocked
```
