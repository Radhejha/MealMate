# @mealmate/contracts

The shared zod schemas and the TypeScript types inferred from them. Every service and the web app import their request and response shapes from here, so the API between the parts is defined in one place.

```ts
import { MealPlanRequestSchema, type MealPlanRequest, createErrorResponse } from '@mealmate/contracts';
```

The package is built to `dist/` with `tsc`. Build it before other workspaces use it: `npm run build -w @mealmate/contracts`.

## Contents

| File | Schemas |
| --- | --- |
| `src/domain.ts` | `MealType`, `Ingredient`, `MealGoal`, `NutrientsPer100g` (values may be `null`), `NutriScore`, `Product` (with optional `quantity`), `RecipeCandidate` (kcal and protein per serving; optional `imageUrl`, `sourceUrl`, `readyInMinutes`, `servings`), `AiPick` (`recipeId`, `why`, `tweak`, `source`: gemini / mock / fallback, `promptVersion`), `DataSource` (real / mock / cache / fallback) and `DATA_SOURCE_HEADER` (`x-data-source`), `MealPlanRequest`, `MealPlanResponse` (`pick` is `null` when no recipe matched; `products` = found Open Food Facts products; optional `message`; `meta` = `MealPlanMeta` with request id, duration, per-service `ServiceCallMeta` and warnings) |
| `src/pick.ts` | Not a schema, a pure function shared by ai-service and gateway: `ruleBasedPick(goal, candidates, source)` = the candidate closest to the target kcal within the limits (ties: fewer missing ingredients), with a short explanation. Used for mock mode and both fallbacks |
| `src/services.ts` | `ServiceName`, `HealthResponse`, and the per-service contracts: `ProductParams`/`ProductResponse` and `ProductSearchQuery`/`ProductSearchResponse` (food-service), `RecipeSearchRequest` (optional `number`, default 5)/`RecipeSearchResponse` (recipe-service), `PickRequest`/`PickResponse` (ai-service) |
| `src/errors.ts` | `ErrorResponse`, `ErrorCode`, `HTTP_STATUS_BY_CODE`, `createErrorResponse()`, `isErrorResponse()` |

Every schema `XSchema` has a matching type `X`.

## Shared error format

Every service returns errors in this shape, with the HTTP status from `HTTP_STATUS_BY_CODE`:

```json
{ "error": { "code": "UPSTREAM_UNAVAILABLE", "message": "recipe-service is not reachable", "service": "recipe-service", "requestId": "3f1c..." } }
```

`service` names the service where the error happened. For errors from a downstream service, that is the failing service. The codes are:

| Code | HTTP | Meaning |
| --- | --- | --- |
| `VALIDATION_ERROR` | 400 | invalid input |
| `NOT_FOUND` | 404 | unknown route |
| `PRODUCT_NOT_FOUND` | 404 | Open Food Facts does not know the barcode |
| `UPSTREAM_TIMEOUT` | 504 | a service or external API did not answer in time |
| `UPSTREAM_UNAVAILABLE` | 503 | a service or external API is not reachable or answered 5xx |
| `UPSTREAM_ERROR` | 502 | a service answered with an error that has no more specific code |
| `UPSTREAM_AUTH_FAILED` | 502 | an external API rejected our API key |
| `UPSTREAM_QUOTA_EXCEEDED` | 503 | an external API's daily quota is used up |
| `UPSTREAM_RATE_LIMITED` | 429 | too many requests to an external API (its limit or ours) |
| `UPSTREAM_INVALID_RESPONSE` | 502 | invalid JSON, or data that does not match the schema or contract |
| `CONFIG_ERROR` | 500 | invalid configuration |
| `INTERNAL_ERROR` | 500 | unexpected error |

## Scripts

`npm run build`, `npm run typecheck` and `npm test` (vitest) in this folder, or with `-w @mealmate/contracts` from the root.
