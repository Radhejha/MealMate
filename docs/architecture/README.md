# Architecture

MealMate is a set of small services. The web app talks only to the **gateway** (backend-for-frontend, [ADR 0006](decisions/0006-web-app-talks-only-to-the-gateway.md)). The gateway calls three services, and each of them owns exactly one external API. All request and response shapes are zod schemas in [`packages/contracts`](../../packages/contracts/). Health route, request id, error format, config loading and timeouts come from [`packages/service-kit`](../../packages/service-kit/).

Status:
- **recipe-service** calls **Spoonacular** and **food-service** calls **Open Food Facts**. Each has a TTL cache and a `mock` fallback; see [ADR 0003](decisions/0003-integration-of-external-apis.md).
- **ai-service** calls **Google Gemini** with structured output, validates the answer, retries once and falls back to a rule-based pick; see [ADR 0004](decisions/0004-llm-integration-in-ai-service.md).
- The **gateway** calls recipe-service and food-service in parallel, degrades gracefully when food-service or ai-service fails, and adds a `meta` block with timings and data sources; see [ADR 0005](decisions/0005-parallel-orchestration-and-graceful-degradation.md).
- The **web app** (`apps/web`, React + Vite) calls only `/api/*` on its own origin. The Vite dev proxy (development) or nginx (Docker) forwards these calls to the gateway, so no CORS is needed. For product suggestions and barcode lookups, the gateway forwards to food-service.

## Components

```mermaid
flowchart LR
    user([User]) -->|browser| web["apps/web<br/>React + Vite<br/>:5173"]
    web -->|"/api/* only<br/>(Vite proxy / nginx)<br/>POST /meal-plan<br/>GET /products/search, /products/:barcode"| gateway["gateway<br/>orchestrator / BFF<br/>:4000"]

    gateway -->|"POST /recipes/search"| recipe["recipe-service<br/>:4002"]
    gateway -->|"GET /products/:barcode<br/>GET /products/search"| food["food-service<br/>:4001"]
    gateway -->|"POST /pick"| ai["ai-service<br/>:4003"]

    recipe -->|"GET /recipes/complexSearch<br/>x-api-key header"| spoon[("Spoonacular API")]
    food -->|"GET /api/v2/product/{barcode}<br/>GET /search (search API)"| off[("Open Food Facts API")]
    ai -->|"POST /v1beta/models/{model}:generateContent<br/>x-goog-api-key header"| gemini[("Google Gemini API")]

    contracts{{"packages/contracts<br/>zod schemas + types"}}
    kit{{"packages/service-kit<br/>health, request id, errors, config,<br/>timeouts, fetchExternal, cache, rate limit"}}
    prompts[/"prompts/pick-v1.md<br/>versioned prompt"/]
    prompts -.-> ai
    contracts -.-> gateway & recipe & food & ai & web
    web x-.-x|"never"| recipe
    kit -.-> gateway & recipe & food & ai
```

## Services

| Service | Port | Endpoints | External API it owns | Config |
| --- | --- | --- | --- | --- |
| `apps/web` | 5173 | the single page (dev: Vite, Docker: nginx); `/api/*` → gateway | none (talks only to the gateway, ADR 0006) | `GATEWAY_URL` for the Vite proxy (default `http://127.0.0.1:4000`) |
| `services/gateway` | 4000 | `GET /health`, `POST /meal-plan`, `GET /products/search?q=`, `GET /products/:barcode` (forwarded to food-service) | none (orchestrates the services below; rule-based fallback pick) | `FOOD_SERVICE_URL`, `RECIPE_SERVICE_URL`, `AI_SERVICE_URL`, `DOWNSTREAM_TIMEOUT_MS` (8000), `AI_SERVICE_TIMEOUT_MS` (30000) |
| `services/food-service` | 4001 | `GET /health`, `GET /products/:barcode`, `GET /products/search?q=` (max 5) | Open Food Facts (API v2 + search API) | `FOOD_SOURCE` (openfoodfacts / mock), `OFF_USER_AGENT`, `OFF_TIMEOUT_MS` (6000), `OFF_PRODUCT_RATE_LIMIT_PER_MIN` (100), `OFF_SEARCH_RATE_LIMIT_PER_MIN` (10), `CACHE_TTL_SECONDS` (600) |
| `services/recipe-service` | 4002 | `GET /health`, `POST /recipes/search` | Spoonacular (`complexSearch`) | `RECIPE_SOURCE` (spoonacular / mock), `SPOONACULAR_API_KEY` (required for spoonacular), `SPOONACULAR_TIMEOUT_MS` (6000), `CACHE_TTL_SECONDS` (600) |
| `services/ai-service` | 4003 | `GET /health`, `POST /pick` | Google Gemini (`generateContent`, structured output) | `AI_SOURCE` (gemini / mock), `GEMINI_API_KEY` (required for gemini), `GEMINI_MODEL` (gemini-3.5-flash-lite), `GEMINI_TIMEOUT_MS` (12000), `GEMINI_THINKING_BUDGET` (512), `GEMINI_RETRY_BACKOFF_MS` (1500), `CACHE_TTL_SECONDS` (600) |

All services also read `HOST`, `LOG_LEVEL`, `LOG_PRETTY` and their own port variable (`GATEWAY_PORT`, `FOOD_SERVICE_PORT`, ...). Config is validated with zod at startup. `npm run dev:mock` forces every `*_SOURCE` to `mock` (no keys needed).

food-, recipe- and ai-service send an `x-data-source` response header (`real`, `cache`, `mock`, or `fallback` from ai-service); the gateway reports it per service in `meta`.

## POST /meal-plan

```mermaid
sequenceDiagram
    autonumber
    participant W as web
    participant G as gateway
    participant R as recipe-service
    participant F as food-service
    participant A as ai-service
    participant GM as Gemini

    W->>G: POST /meal-plan {fridgeItems, goal}<br/>x-request-id (optional)
    G->>G: validate MealPlanRequest (zod)<br/>request id = header or new UUID
    par recipes and products in parallel
        G->>R: POST /recipes/search {ingredients, goal}<br/>timeout 8 s
        Note over R: cache hit? answer directly<br/>else Spoonacular complexSearch (6 s)
        R-->>G: {candidates}, x-data-source
    and for every scanned barcode
        G->>F: GET /products/:barcode<br/>timeout 8 s
        Note over F: cache, rate limit,<br/>Open Food Facts API v2 (6 s)
        F-->>G: Product, or 404 PRODUCT_NOT_FOUND (skipped)
    end
    alt recipe-service failed
        G-->>W: ErrorResponse, service = recipe-service (503 / 504 / 502 / 429)
    else no candidates
        G-->>W: 200 {pick: null, candidates: [], products, message, meta}
    end
    Note over G: food-service failed? plan without that product, warning in meta
    G->>A: POST /pick {goal, fridgeItems, candidates, products}<br/>timeout 30 s
    alt AI_SOURCE=gemini, not in cache
        A->>GM: generateContent: prompt pick-v1, responseSchema<br/>(recipeId enum of candidate ids), timeout 12 s
        GM-->>A: {recipeId, why, tweak} + usageMetadata
        A->>A: validate (zod): known id, max 2 / 1 sentences, no kcal or protein numbers
        opt invalid answer (once): ask again with the problems / HTTP 503 (once): retry after 1.5 s
            A->>GM: generateContent
            GM-->>A: answer
        end
        A->>A: still invalid or 503 again: rule-based pick, source fallback
    end
    A-->>G: AiPick {recipeId, why, tweak, source, promptVersion}, x-data-source
    alt ai-service failed (down, timeout, bad key, quota, unknown id)
        G->>G: rule-based pick, source fallback, warning in meta
    end
    G->>G: shoppingList = picked recipe's missingIngredients<br/>validate MealPlanResponse (zod)
    G-->>W: 200 {pick, candidates, shoppingList, products, meta}
```

`meta` holds the request id, the total duration, and per service `called`, `durationMs`, `source` (real / mock / cache / fallback) and `calls`, plus `warnings` for everything that was degraded. kcal and protein in the answer always come from Spoonacular, never from the AI.

## Cross-cutting rules

- **Shared error format.** Every error from every service has the shape `{ "error": { "code", "message", "service", "requestId" } }`, with the HTTP status that belongs to the code (see `packages/contracts/src/errors.ts`).
- **Validation on both sides.** Input is validated with the contract schemas (invalid → `400 VALIDATION_ERROR`). Output is validated before it is sent (mismatch → `500 INTERNAL_ERROR`). The gateway also validates every answer it receives from a service.
- **Timeouts.** Every outgoing HTTP call has a timeout (`callService` between services, `fetchExternal` to external APIs). The service timeouts for external APIs (6 s) are shorter than the gateway's timeouts for the services (8 s), so the service that knows the cause reports it. Gemini gets 12 s per call (at most 2 calls plus a 1.5 s backoff), and the gateway waits 30 s for ai-service.
- **External APIs** (see [ADR 0003](decisions/0003-integration-of-external-apis.md)):
  - the key goes in a header;
  - every response is validated with zod before mapping;
  - external failures map to clear error codes;
  - a TTL cache (`CACHE_TTL_SECONDS`, default 10 minutes) protects the quota;
  - Spoonacular quota headers are logged;
  - food-service enforces Open Food Facts' rate limits;
  - `RECIPE_SOURCE` / `FOOD_SOURCE` / `AI_SOURCE=mock` switch to example data;
  - tests use recorded fixtures and never call the real APIs.

  | External situation | Code | HTTP |
  | --- | --- | --- |
  | timeout | `UPSTREAM_TIMEOUT` | 504 |
  | not reachable / 5xx | `UPSTREAM_UNAVAILABLE` | 503 |
  | bad API key (401/403; Gemini: 400 API_KEY_INVALID) | `UPSTREAM_AUTH_FAILED` | 502 |
  | daily quota used up (402; Gemini: 429 per day) | `UPSTREAM_QUOTA_EXCEEDED` | 503 |
  | unknown Gemini model (404) | `CONFIG_ERROR` | 500 |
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
- [ADR 0004: LLM integration in ai-service](decisions/0004-llm-integration-in-ai-service.md)
- [ADR 0005: Parallel orchestration and graceful degradation in the gateway](decisions/0005-parallel-orchestration-and-graceful-degradation.md)
- [ADR 0006: The web app talks only to the gateway (BFF)](decisions/0006-web-app-talks-only-to-the-gateway.md)
