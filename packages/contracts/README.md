# @mealmate/contracts

The shared zod schemas and the TypeScript types inferred from them. Every service and the web app import their request and response shapes from here, so the API between the parts is defined in one place.

```ts
import { MealPlanRequestSchema, type MealPlanRequest, createErrorResponse } from '@mealmate/contracts';
```

The package is built to `dist/` with `tsc`. Build it before other workspaces use it: `npm run build -w @mealmate/contracts`.

## Contents

| File | Schemas |
| --- | --- |
| `src/domain.ts` | `MealType`, `Ingredient`, `MealGoal`, `NutrientsPer100g`, `NutriScore`, `Product`, `RecipeCandidate`, `AiPick`, `MealPlanRequest`, `MealPlanResponse` |
| `src/services.ts` | `ServiceName`, `HealthResponse`, and the per-service contracts: `ProductParams`/`ProductResponse` (food-service), `RecipeSearchRequest`/`RecipeSearchResponse` (recipe-service), `PickRequest`/`PickResponse` (ai-service) |
| `src/errors.ts` | `ErrorResponse`, `ErrorCode`, `HTTP_STATUS_BY_CODE`, `createErrorResponse()`, `isErrorResponse()` |

Every schema `XSchema` has a matching type `X`.

## Shared error format

Every service returns errors in this shape, with the HTTP status from `HTTP_STATUS_BY_CODE`:

```json
{ "error": { "code": "UPSTREAM_UNAVAILABLE", "message": "recipe-service is not reachable", "service": "recipe-service", "requestId": "3f1c..." } }
```

`service` names the service where the error happened. For errors from a downstream service, that is the failing service. The codes are `VALIDATION_ERROR` (400), `NOT_FOUND` (404), `UPSTREAM_TIMEOUT` (504), `UPSTREAM_UNAVAILABLE` (503), `UPSTREAM_ERROR` (502), `CONFIG_ERROR` (500) and `INTERNAL_ERROR` (500).

## Scripts

`npm run build`, `npm run typecheck` and `npm test` (vitest) in this folder, or with `-w @mealmate/contracts` from the root.
