# services/recipe-service

Microservice that wraps **Spoonacular**: finds recipes for the available ingredients that fit a meal goal.

- Port: `4002` (`RECIPE_SERVICE_PORT`)
- `GET /health`
- `POST /recipes/search` with `RecipeSearchRequest { ingredients, goal, number? }` → `RecipeSearchResponse { candidates }`

## How a search works

`GET https://api.spoonacular.com/recipes/complexSearch` with these parameters:

| Parameter | Value |
| --- | --- |
| `includeIngredients` | the fridge item names, lower-cased, de-duplicated, sorted |
| `type` | breakfast → `breakfast`, lunch/dinner → `main course`, snack → `snack` |
| `maxCalories` | `goal.maxKcal`, or 120 % of `goal.targetKcal` if no maximum is given |
| `minProtein` | `goal.minProteinG` (only if set) |
| `number` | `number` from the request (default 5, max 10) |
| fixed | `sort=min-missing-ingredients`, `fillIngredients=true`, `addRecipeNutrition=true` |

- The key is sent in the **`x-api-key` header**, never in the URL.
- The response is validated with a zod schema (`src/spoonacular.ts`; unknown fields are ignored). Each result is then mapped to a `RecipeCandidate`:
  - `kcal` and `proteinG` per serving;
  - `usedIngredients` and `missingIngredients`;
  - optionally `imageUrl`, `sourceUrl`, `readyInMinutes` and `servings`.
- Recipes without calories or protein are skipped (logged as a warning).
- After every real call, the quota headers are logged at info level, e.g. `Spoonacular quota: used 1.43, left 48.58`.
- The response header `x-data-source` says where the answer came from: `real`, `cache` or `mock` (shown by the gateway in `meta`).
- Results are cached in memory for `CACHE_TTL_SECONDS` (default 600). A repeated search with the same ingredients (any order) and goal costs no quota.
- Spoonacular's free plan has **50 points per day**; one search costs about 1.4 points.

## Errors

| Situation | Code | HTTP |
| --- | --- | --- |
| Spoonacular: 401/403 (bad key) | `UPSTREAM_AUTH_FAILED` | 502 |
| Spoonacular: 402 (daily quota used up) | `UPSTREAM_QUOTA_EXCEEDED` | 503 |
| Spoonacular: 429 (rate limit) | `UPSTREAM_RATE_LIMITED` | 429 |
| Spoonacular: 5xx or not reachable | `UPSTREAM_UNAVAILABLE` | 503 |
| no answer within `SPOONACULAR_TIMEOUT_MS` | `UPSTREAM_TIMEOUT` | 504 |
| not JSON, or missing required fields | `UPSTREAM_INVALID_RESPONSE` | 502 |
| invalid request | `VALIDATION_ERROR` | 400 |

Error messages never contain the API key.

## Config

| Variable | Default | Meaning |
| --- | --- | --- |
| `RECIPE_SOURCE` | `spoonacular` | `spoonacular` = real API, `mock` = fixed example data (no key, no quota) |
| `SPOONACULAR_API_KEY` | none | **required** when `RECIPE_SOURCE=spoonacular`; the service does not start without it |
| `SPOONACULAR_TIMEOUT_MS` | `6000` | timeout for Spoonacular (keep below the gateway's `DOWNSTREAM_TIMEOUT_MS`) |
| `SPOONACULAR_BASE_URL` | `https://api.spoonacular.com` | for tests and proxies |
| `CACHE_TTL_SECONDS` | `600` | cache lifetime, `0` = no cache |

## Run and test

```bash
npm run dev:recipe
npm test -w @mealmate/recipe-service    # never calls Spoonacular: uses test/fixtures/ and a mocked fetch
curl -X POST localhost:4002/recipes/search -H "content-type: application/json" \
  -d '{"ingredients":["chicken breast","rice"],"goal":{"mealType":"lunch","targetKcal":600,"minProteinG":40}}'
```

`test/fixtures/spoonacular-complexsearch.json` is a real response recorded on 2026-12-19, trimmed to the fields the service uses.
