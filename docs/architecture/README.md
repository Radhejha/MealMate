# Architecture

MealMate is a set of small services. The web app talks only to the **gateway**. The gateway calls three services, and each of them owns exactly one external API. All request and response shapes are zod schemas in [`packages/contracts`](../../packages/contracts/). Health route, request id, error format, config loading and timeouts come from [`packages/service-kit`](../../packages/service-kit/).

Status: skeletons. The three services return placeholder data and do not call their external APIs yet. The web app does not exist yet.

## Components

```mermaid
flowchart LR
    user([User]) --> web["apps/web<br/>React + Vite<br/>:5173"]
    web -->|"POST /meal-plan"| gateway["gateway<br/>orchestrator / BFF<br/>:4000"]

    gateway -->|"POST /recipes/search"| recipe["recipe-service<br/>:4002"]
    gateway -->|"GET /products/:barcode"| food["food-service<br/>:4001"]
    gateway -->|"POST /pick"| ai["ai-service<br/>:4003"]

    recipe --> spoon[("Spoonacular API")]
    food --> off[("Open Food Facts API")]
    ai --> gemini[("Google Gemini API")]

    contracts{{"packages/contracts<br/>zod schemas + types"}}
    kit{{"packages/service-kit<br/>health, request id,<br/>errors, config, timeouts"}}
    contracts -.-> gateway & recipe & food & ai & web
    kit -.-> gateway & recipe & food & ai
```

## Services

| Service | Port | Endpoints | External API it owns | Config |
| --- | --- | --- | --- | --- |
| `apps/web` (planned) | 5173 | UI | none (talks only to the gateway) | n/a |
| `services/gateway` | 4000 | `GET /health`, `POST /meal-plan` | none (orchestrates the services below) | `FOOD_SERVICE_URL`, `RECIPE_SERVICE_URL`, `AI_SERVICE_URL`, `DOWNSTREAM_TIMEOUT_MS` (5000), `AI_SERVICE_TIMEOUT_MS` (15000) |
| `services/food-service` | 4001 | `GET /health`, `GET /products/:barcode` | Open Food Facts | n/a |
| `services/recipe-service` | 4002 | `GET /health`, `POST /recipes/search` | Spoonacular | `SPOONACULAR_API_KEY` |
| `services/ai-service` | 4003 | `GET /health`, `POST /pick` | Google Gemini | `GEMINI_API_KEY`, `GEMINI_MODEL` |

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
    G->>R: POST /recipes/search {ingredients, goal}<br/>x-request-id, timeout 5 s
    R-->>G: {candidates}
    opt for every scanned item (barcode), in parallel
        G->>F: GET /products/:barcode<br/>x-request-id, timeout 5 s
        F-->>G: Product, or 404 (item skipped)
    end
    G->>A: POST /pick {goal, fridgeItems, candidates, products}<br/>x-request-id, timeout 15 s
    A-->>G: {recipeId, why, tweak}
    G->>G: shoppingList = picked recipe's missingIngredients<br/>validate MealPlanResponse (zod)
    G-->>W: 200 {pick, candidates, shoppingList}

    Note over G,A: If a service is down or too slow, the gateway stops and answers<br/>503 UPSTREAM_UNAVAILABLE / 504 UPSTREAM_TIMEOUT / 502 UPSTREAM_ERROR<br/>with error.service = the failing service
```

## Cross-cutting rules

- **Shared error format.** Every error from every service has the shape `{ "error": { "code", "message", "service", "requestId" } }`, with the HTTP status that belongs to the code (see `packages/contracts/src/errors.ts`).
- **Validation on both sides.** Input is validated with the contract schemas (invalid → `400 VALIDATION_ERROR`). Output is validated before it is sent (mismatch → `500 INTERNAL_ERROR`). The gateway also validates every answer it receives from a service.
- **Timeouts.** Every outgoing HTTP call has a timeout (`callService` in service-kit).
- **Request id.** Taken from `x-request-id` or newly created, returned in the response header, passed on to every downstream call, and present in every log line as `requestId`. One request can be followed through all services.
- **Secrets.** API keys come only from environment variables (`.env` locally, per-service variables in Docker Compose). They never appear in code or logs.

## Decisions

Architecture Decision Records are in [decisions/](decisions/):

- [ADR 0001: One microservice per external API, with a gateway as orchestrator](decisions/0001-one-service-per-external-api-with-gateway.md)
- [ADR 0002: TypeScript, Fastify and shared zod contracts](decisions/0002-typescript-fastify-zod-contracts.md)
