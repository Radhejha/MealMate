# Architecture

MealMate is a set of small services. The web app talks only to the **gateway**. The gateway calls three services, and each of them owns exactly one external API. All request and response shapes are zod schemas in [`packages/contracts`](../../packages/contracts/). Health route, request id, error format, config loading and timeouts come from [`packages/service-kit`](../../packages/service-kit/).

Status:
- **recipe-service** calls **Spoonacular** and **food-service** calls **Open Food Facts**. Each has a TTL cache and a `mock` fallback; see [ADR 0003](decisions/0003-integration-of-external-apis.md).
- **ai-service** still returns a placeholder pick.
- The web app does not exist yet.

## Components

```mermaid
flowchart LR
    user([User]) --> web["apps/web<br/>React + Vite<br/>:5173"]
    web -->|"POST /meal-plan"| gateway["gateway<br/>orchestrator / BFF<br/>:4000"]

    gateway -->|"POST /recipes/search"| recipe["recipe-service<br/>:4002"]
    gateway -->|"GET /products/:barcode"| food["food-service<br/>:4001"]
    gateway -->|"POST /pick"| ai["ai-service<br/>:4003"]

    recipe -->|"GET /recipes/complexSearch<br/>x-api-key header"| spoon[("Spoonacular API")]
    food -->|"GET /api/v2/product/{barcode}<br/>GET /search (search API)"| off[("Open Food Facts API")]
    ai --> gemini[("Google Gemini API")]

    contracts{{"packages/contracts<br/>zod schemas + types"}}
    kit{{"packages/service-kit<br/>health, request id, errors, config,<br/>timeouts, fetchExternal, cache, rate limit"}}
    contracts -.-> gateway & recipe & food & ai & web
    kit -.-> gateway & recipe & food & ai
```

## Services

| Service | Port | Endpoints | External API it owns | Config |
| --- | --- | --- | --- | --- |
| `apps/web` (planned) | 5173 | UI | none (talks only to the gateway) | n/a |
| `services/gateway` | 4000 | `GET /health`, `POST /meal-plan` | none (orchestrates the services below) | `FOOD_SERVICE_URL`, `RECIPE_SERVICE_URL`, `AI_SERVICE_URL`, `DOWNSTREAM_TIMEOUT_MS` (8000), `AI_SERVICE_TIMEOUT_MS` (15000) |
| `services/food-service` | 4001 | `GET /health`, `GET /products/:barcode`, `GET /products/search?q=` (max 5) | Open Food Facts (API v2 + search API) | `FOOD_SOURCE` (openfoodfacts / mock), `OFF_USER_AGENT`, `OFF_TIMEOUT_MS` (6000), `OFF_PRODUCT_RATE_LIMIT_PER_MIN` (100), `OFF_SEARCH_RATE_LIMIT_PER_MIN` (10), `CACHE_TTL_SECONDS` (600) |
| `services/recipe-service` | 4002 | `GET /health`, `POST /recipes/search` | Spoonacular (`complexSearch`) | `RECIPE_SOURCE` (spoonacular / mock), `SPOONACULAR_API_KEY` (required for spoonacular), `SPOONACULAR_TIMEOUT_MS` (6000), `CACHE_TTL_SECONDS` (600) |
| `services/ai-service` | 4003 | `GET /health`, `POST /pick` | Google Gemini (placeholder for now) | `GEMINI_API_KEY`, `GEMINI_MODEL` |

All services also read `HOST`, `LOG_LEVEL`, `LOG_PRETTY` and their own port variable (`GATEWAY_PORT`, `FOOD_SERVICE_PORT`, ...). Config is validated with zod at startup.

## POST /meal-plan

```mermaid
sequenceDiagram
    autonumber
    participant W as web
    participant G as gateway
    participant R as recipe-service
    participant F as food-service
    participant A as ai-service

    W->>G: POST /meal-plan {fridgeItems, goal}<br/>x-request-id (optional)
    G->>G: validate MealPlanRequest (zod)<br/>request id = header or new UUID
    G->>R: POST /recipes/search {ingredients, goal}<br/>x-request-id, timeout 8 s
    Note over R: cache hit? answer directly<br/>else Spoonacular complexSearch (timeout 6 s),<br/>validate with zod, map, log quota
    R-->>G: {candidates}
    alt no candidates
        G-->>W: 200 {pick: null, candidates: [], shoppingList: [], message}
    end
    opt for every scanned item (barcode), in parallel
        G->>F: GET /products/:barcode<br/>x-request-id, timeout 8 s
        Note over F: cache, rate limit,<br/>Open Food Facts API v2 (timeout 6 s)
        F-->>G: Product, or 404 PRODUCT_NOT_FOUND (item skipped)
    end
    G->>A: POST /pick {goal, fridgeItems, candidates, products}<br/>x-request-id, timeout 15 s
    A-->>G: {recipeId, why, tweak}
    G->>G: shoppingList = picked recipe's missingIngredients<br/>validate MealPlanResponse (zod)
    G-->>W: 200 {pick, candidates, shoppingList}

    Note over G,A: On failure the gateway stops and answers with the shared ErrorResponse, error.service = the failing service:<br/>service down / too slow: 503 UPSTREAM_UNAVAILABLE, 504 UPSTREAM_TIMEOUT<br/>external API problem, passed on: 502 UPSTREAM_AUTH_FAILED, 503 UPSTREAM_QUOTA_EXCEEDED,<br/>429 UPSTREAM_RATE_LIMITED, 502 UPSTREAM_INVALID_RESPONSE
```

## Cross-cutting rules

- **Shared error format.** Every error from every service has the shape `{ "error": { "code", "message", "service", "requestId" } }`, with the HTTP status that belongs to the code (see `packages/contracts/src/errors.ts`).
- **Validation on both sides.** Input is validated with the contract schemas (invalid → `400 VALIDATION_ERROR`). Output is validated before it is sent (mismatch → `500 INTERNAL_ERROR`). The gateway also validates every answer it receives from a service.
- **Timeouts.** Every outgoing HTTP call has a timeout (`callService` between services, `fetchExternal` to external APIs). The service timeouts for external APIs (6 s) are shorter than the gateway's timeouts for the services (8 s), so the service that knows the cause reports it.
- **External APIs** (see [ADR 0003](decisions/0003-integration-of-external-apis.md)):
  - the key goes in a header;
  - every response is validated with zod before mapping;
  - external failures map to clear error codes;
  - a TTL cache (`CACHE_TTL_SECONDS`, default 10 minutes) protects the quota;
  - Spoonacular quota headers are logged;
  - food-service enforces Open Food Facts' rate limits;
  - `RECIPE_SOURCE` / `FOOD_SOURCE=mock` switch to example data;
  - tests use recorded fixtures and never call the real APIs.

  | External situation | Code | HTTP |
  | --- | --- | --- |
  | timeout | `UPSTREAM_TIMEOUT` | 504 |
  | not reachable / 5xx | `UPSTREAM_UNAVAILABLE` | 503 |
  | bad API key (401/403) | `UPSTREAM_AUTH_FAILED` | 502 |
  | daily quota used up (402) | `UPSTREAM_QUOTA_EXCEEDED` | 503 |
  | rate limit (429 or own limit) | `UPSTREAM_RATE_LIMITED` | 429 |
  | invalid JSON / schema mismatch | `UPSTREAM_INVALID_RESPONSE` | 502 |
  | product not found | `PRODUCT_NOT_FOUND` | 404 |
- **Request id.** Taken from `x-request-id` or newly created, returned in the response header, passed on to every downstream call, and present in every log line as `requestId`. One request can be followed through all services.
- **Secrets.** API keys come only from environment variables (`.env` locally, per-service variables in Docker Compose). They never appear in code or logs.

## Decisions

Architecture Decision Records are in [decisions/](decisions/):

- [ADR 0001: One microservice per external API, with a gateway as orchestrator](decisions/0001-one-service-per-external-api-with-gateway.md)
- [ADR 0002: TypeScript, Fastify and shared zod contracts](decisions/0002-typescript-fastify-zod-contracts.md)
- [ADR 0003: Integration of external APIs](decisions/0003-integration-of-external-apis.md)
