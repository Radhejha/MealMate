# CLAUDE.md

Guidance for Claude Code in this repository. Read this first in every session.

## Project

**MealMate** is a university project for the course *From Coding to Composing: Mash-Up Engineering with AI and APIs*. The course grades the code **and** the documented AI-assisted process.

Use case: users enter or scan the food they have, set a meal goal (for example "lunch, about 600 kcal, at least 45 g protein") and get

1. product and nutrition data for their food from **Open Food Facts** (barcode lookup),
2. recipes that fit the goal from **Spoonacular**,
3. an AI pick with a short explanation and one tweak from **Google Gemini**.

Course rules: a clearly defined use case, at least two external APIs, a microservice architecture, built primarily with generative AI tools.

## Architecture

npm workspaces monorepo, TypeScript everywhere, Node 20+. Diagrams, the service table and the `POST /meal-plan` sequence are in [docs/architecture/README.md](docs/architecture/README.md); decisions are in ADR 0001–0006.

```
apps/web :5173 ──/api──>  services/gateway :4000 (Fastify, orchestrator / BFF)
                                  ├──> services/recipe-service :4002  ──> Spoonacular
                                  ├──> services/food-service   :4001  ──> Open Food Facts
                                  └──> services/ai-service     :4003  ──> Google Gemini
packages/contracts:   shared zod schemas + types + ErrorResponse (used by all of the above)
packages/service-kit: shared Fastify setup: /health, x-request-id, error handler, zod config, callService with timeouts
```

Current state:
- recipe-service calls **Spoonacular** and food-service calls **Open Food Facts**, both with a zod-validated mapping, a TTL cache and a `mock` fallback ([ADR 0003](docs/architecture/decisions/0003-integration-of-external-apis.md)).
- ai-service calls **Gemini** with structured output. The versioned prompt is `services/ai-service/prompts/pick-v1.md`. The answer is validated with zod and retried once (also once after a 503), then a rule-based `fallback` is used. The AI never supplies nutrition values ([ADR 0004](docs/architecture/decisions/0004-llm-integration-in-ai-service.md)).
- The gateway calls recipe- and food-service in parallel. If food- or ai-service fails it degrades with a warning, and every plan has a `meta` block. Services report their data source in the `x-data-source` header ([ADR 0005](docs/architecture/decisions/0005-parallel-orchestration-and-graceful-degradation.md)).
- The web app (`apps/web`: React 19, Vite 8, Tailwind 4) calls only relative `/api/*` URLs: the Vite dev proxy, or nginx in Docker, forwards them to the gateway (no CORS). The gateway also forwards `GET /products/search` and `GET /products/:barcode` to food-service for it. Types and schemas come from `@mealmate/contracts`; requests and answers are validated in the browser too ([ADR 0006](docs/architecture/decisions/0006-web-app-talks-only-to-the-gateway.md)). Its tests use vitest + React Testing Library with the API mocked. All its dependencies are `devDependencies` (static bundle).
- Check-In II demo: [docs/checkin2/demo-script.md](docs/checkin2/demo-script.md).

A new service or route follows the existing pattern: `src/config.ts` (zod schema with `baseConfigShape`), `src/app.ts` (`buildApp(config)` with `createService`, `parseInput`/`parseOutput`), `src/server.ts` (`loadConfigOrExit` + `startService`), `src/dev.ts` (pretty logs), `src/app.test.ts` (vitest with `app.inject`). Downstream calls go through `callService`.

External APIs (ADR 0003): one client file per API in the owning service (e.g. `src/spoonacular.ts`, `src/openfoodfacts.ts`, `src/gemini.ts`) with:
- a zod schema of the external response (only the fields used), a mapping to the contracts, and the call via `fetchExternal` (timeout, error-code mapping, `secrets`);
- keys only in headers;
- a `TtlCache` around real calls, a `*_SOURCE=mock` switch (also forced by `--mock` in `src/dev.ts`), and the `x-data-source` response header.

LLM calls (ADR 0004): prompts are versioned files (`prompts/<name>-vN.md`; never edit a released version, add a new one); untrusted text goes into a delimited, escaped data block; the AI chooses, the APIs supply the facts.

Tests never call real APIs. They use recorded fixtures in `services/*/test/fixtures/` and `vi.stubGlobal('fetch', ...)`. **Spoonacular quota is small (50 points/day, ~1.4 per search): keep real calls to a minimum and say how many you made.** The same goes for Gemini (free tier, rate-limited, sometimes overloaded): use the free `models.get` / `models.list` calls for diagnosis before spending a `generateContent` call.

## Folder map

| Path | Content |
| --- | --- |
| `apps/web/` | React + Vite + TypeScript frontend; talks only to the gateway |
| `services/gateway/` | Fastify orchestrator / backend-for-frontend |
| `services/food-service/` | Wraps Open Food Facts |
| `services/recipe-service/` | Wraps Spoonacular |
| `services/ai-service/` | Wraps Google Gemini |
| `packages/contracts/` | Shared zod schemas, inferred types, shared error format |
| `packages/service-kit/` | Shared Fastify setup for all services (health, request id, errors, config, HTTP client) |
| `services/*/Dockerfile`, `docker-compose.yml` | Optional container setup |
| `docs/architecture/` | Architecture overview with Mermaid diagrams and service table |
| `docs/examples/` | Example requests, e.g. `meal-plan-request.json` |
| `docs/architecture/decisions/` | ADRs (`NNNN-title.md`, template in the README): 0001 service per API + gateway, 0002 TypeScript/Fastify/zod, 0003 external APIs, 0004 LLM in ai-service, 0005 parallel orchestration + degradation |
| `docs/diary/` | Daily diary `YYYY-MM-DD.md` (drafts via `/diary`) |
| `docs/prompts/` | `prompt-dump.md` (generated, annotated by hand) and prompt write-ups |
| `docs/reflection/` | Reflection on the AI-assisted process |
| `docs/course/` | Course material and context files |
| `logs/prompts/` | Raw prompt log, written by the `UserPromptSubmit` hook |
| `logs/sessions/` | Session transcripts, written by the `Stop`/`SessionEnd` hooks |
| `scripts/` | Repository helper scripts |
| `.claude/` | Project settings (hooks), hook scripts, slash commands |

## How to run things

```bash
npm install
npm run dev            # build packages, then start the four services (tsx watch) and the web app (Vite, http://localhost:5173) with coloured prefixes
npm run dev:mock       # same, but every *_SOURCE=mock: no keys, no quota (for graders)
npm run dev:demo       # like dev, without --kill-others-on-fail: stop ai-service alone to show the fallback
npm run dev:gateway    # start one service on its own (also dev:food, dev:recipe, dev:ai, dev:web), e.g. to stop it in a demo
npm test               # build packages, then run all vitest tests (root vitest.config.ts, one summary)
npm run build          # contracts -> service-kit -> services (tsc to dist/)
npm run typecheck      # tsc --noEmit in every workspace
npm run log:backfill   # copy this project's Claude Code transcripts into logs/sessions/
npm run log:export     # regenerate docs/prompts/prompt-dump.md (keeps annotations)
```

Optional, with Docker: `docker compose up --build` builds one image per service (`services/*/Dockerfile`, build context = repo root, multi-stage, production deps only, `HOST=0.0.0.0`, healthcheck on `/health`) and publishes ports 4000–4003, plus the web app (`apps/web/Dockerfile`: Vite build served by nginx, `/api` proxied to the gateway) on 5173. API keys are passed from the root `.env`, and each service gets only its own. `npm run dev` stays the main way to run things.

`packages/contracts` and `packages/service-kit` are used from their built `dist/`. After changing them while `npm run dev` is running, run `npm run build:packages`; tsx then restarts the services.

Dev logs are pretty-printed with pino-pretty (`src/dev.ts` in each service sets `LOG_PRETTY=true`), one line per entry with the request id in front: `[13:30:51.415] INFO: [demo-3] incoming request POST /recipes/search`. Production and Docker log JSON. Note: `npm test` and `npm run build:packages` rebuild the shared packages, so a running `npm run dev` restarts and its caches are emptied. With `npm run dev`, one crashing service stops the others (`--kill-others-on-fail`); for a demo of a failing service, use `npm run dev:demo` and stop one service (see docs/checkin2/demo-script.md), or start the services one by one with the `dev:*` scripts.

## Calling the services

| Service | Port | Endpoints |
| --- | --- | --- |
| gateway | 4000 | `GET /health`, `POST /meal-plan`, `GET /products/search?q=`, `GET /products/:barcode` (forwarded to food-service) |
| food-service | 4001 | `GET /health`, `GET /products/:barcode` (unknown → `404 PRODUCT_NOT_FOUND`), `GET /products/search?q=` |
| recipe-service | 4002 | `GET /health`, `POST /recipes/search` |
| ai-service | 4003 | `GET /health`, `POST /pick` |
| web | 5173 | the page; `/api/*` → gateway (e.g. `curl http://localhost:5173/api/health`) |

```bash
curl http://localhost:4000/health
curl -X POST http://localhost:4000/meal-plan -H "content-type: application/json" -H "x-request-id: demo-1" \
  --data-binary @docs/examples/meal-plan-request.json
```

On Windows PowerShell use `curl.exe` (not the `curl` alias), on one line. `RECIPE_SOURCE=mock` / `FOOD_SOURCE=mock` / `AI_SOURCE=mock` (in `.env` or the environment, or all at once with `npm run dev:mock`) switch to example data without key, quota or network. Errors always have the shape `{ "error": { "code", "message", "service", "requestId" } }`; for a failing downstream service, `service` names it (503/504/502). Only a recipe-service failure ends `/meal-plan` with an error; food- and ai-service failures give a `200` with warnings in `meta` (and `pick.source: "fallback"`).

## AI collaboration logging

Prompt and session logging runs automatically through the hooks in `.claude/settings.json` (see README.md). Slash command: `/diary` writes or updates today's diary draft in `docs/diary/`.

## Rules for Claude (every session)

1. **Small steps.** Work in small, reviewable steps. After each finished step, propose a Conventional Commits message (`feat:`, `fix:`, `docs:`, `chore:`, `refactor:`, `test:` ...) and **commit only when the user says so**. This stays the default; one-go runs are a deliberate exception that the user states in the prompt.
2. **No secrets anywhere.** Never put API keys in code, logs, docs or chat. Read them from `.env` (template: `.env.example`). Never print `.env` contents.
3. **Microservice contract.** Each microservice:
   - owns exactly **one** external API,
   - exposes `GET /health`,
   - validates input **and** output with zod schemas from `packages/contracts`,
   - uses timeouts for every outgoing request,
   - returns errors in the **one shared JSON error format** defined in `packages/contracts`.
4. **ADRs.** Record important design decisions as short ADRs in `docs/architecture/decisions/`.
5. **Docs in sync.** Keep the READMEs, this file and the docs in sync with the code in the same step that changes the code.
6. **Course context file.** If `docs/course/` contains a context file from the course, follow its rules for logging and documentation; they take precedence over the defaults here.
7. Do not edit `logs/` by hand; it is written by the hooks and scripts.
