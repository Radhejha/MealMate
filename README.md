# MealMate

**Cook what you have, hit your meal goal.**

MealMate is a web app where you enter or scan the food you have at home, say what kind of meal you want (for example *"lunch, about 600 kcal, at least 45 g protein"*), and get recipes that fit, plus an AI pick with a short explanation and one tweak to make it fit even better.

It is a university project for the course *From Coding to Composing: Mash-Up Engineering with AI and APIs*. It mashes up three external APIs in a microservice architecture and is built primarily with generative AI tools. The AI-assisted process is documented as part of the project.

| External API | Used for |
| --- | --- |
| [Open Food Facts](https://world.openfoodfacts.org/data) | Barcode lookup and nutrition data |
| [Spoonacular](https://spoonacular.com/food-api) | Recipes that fit the ingredients and the meal goal |
| [Google Gemini](https://ai.google.dev/) | AI pick, short explanation and a tweak |

<!-- Screenshot placeholder: replace with a real screenshot of http://localhost:5173 after a search, e.g. docs/images/web-app.png -->
> **Screenshot:** _coming soon_ (`docs/images/web-app.png`: the result page with the pick card and the open "Under the hood" panel).

## Quick start without API keys

For graders and first-time users: this runs the whole system with example data. It needs no API keys, no `.env` file and no network access to the external APIs. Node.js 20 or newer is required.

```bash
git clone https://github.com/Radhejha/MealMate.git mealmate
cd mealmate
npm install
npm run dev:mock
```

`npm run dev:mock` starts the web app and all four services with `RECIPE_SOURCE=mock`, `FOOD_SOURCE=mock` and `AI_SOURCE=mock`. These settings override any values in `.env`, and it works the same in Windows cmd, PowerShell, macOS and Linux.

Then open **http://localhost:5173**. Add a few items (for example "chicken breast", "rice" and the barcode `20047559`), keep the default goal and press **Find my meal**. Or, in a second terminal, call the gateway directly:

```bash
curl -X POST http://localhost:4000/meal-plan -H "content-type: application/json" --data-binary @docs/examples/meal-plan-request.json
```

On Windows PowerShell, use `curl.exe` instead of `curl`. The answer is a full meal plan: example recipes, a rule-based pick with `"source": "mock"`, a shopping list and a `meta` block in which every service reports `"source": "mock"`. Stop it with `Ctrl+C`.

To use the real APIs, follow [Setup](#setup) below. In real mode a service refuses to start if its key is missing, and it says which key to set.

## Repository

GitHub (private): <https://github.com/Radhejha/MealMate>

## Architecture

npm workspaces monorepo, TypeScript everywhere, Fastify services, shared zod contracts.

```
apps/web :5173 ──/api──>  services/gateway :4000  (orchestrator / BFF; the web app talks only to it)
                            ├──> services/recipe-service :4002  ──> Spoonacular
                            ├──> services/food-service   :4001  ──> Open Food Facts
                            └──> services/ai-service     :4003  ──> Google Gemini
packages/contracts:   shared zod schemas, types and error format
packages/service-kit: shared Fastify setup (health, request id, errors, config, timeouts)
```

Each service owns exactly one external API, exposes `GET /health`, validates its input and output with the shared zod schemas, uses timeouts and returns errors in one shared JSON format. Diagrams and the service table are in [docs/architecture/](docs/architecture/README.md). Design decisions are recorded as ADRs in [docs/architecture/decisions/](docs/architecture/decisions/).

> **Status:**
> - **recipe-service** uses the real **Spoonacular** API and **food-service** uses the real **Open Food Facts** API, each with a cache, clear error codes and a `mock` fallback ([ADR 0003](docs/architecture/decisions/0003-integration-of-external-apis.md)).
> - **ai-service** uses **Google Gemini** with structured output. The AI only chooses the recipe and writes the explanation and the tweak, and every answer is validated. Invalid answers are retried once, then a rule-based pick is used ([ADR 0004](docs/architecture/decisions/0004-llm-integration-in-ai-service.md)).
> - The **gateway** calls recipes and products in parallel and still answers when Open Food Facts or Gemini fail. Every plan has a `meta` block with timings and data sources ([ADR 0005](docs/architecture/decisions/0005-parallel-orchestration-and-graceful-degradation.md)).
> - The **web app** (`apps/web`, React + Vite + Tailwind) talks only to the gateway, through `/api` (Vite dev proxy, or nginx in Docker). It shows the pick with an "AI pick" or "Fallback pick" badge, the shopping list, the product nutrition and an "Under the hood" panel with the `meta` block ([ADR 0006](docs/architecture/decisions/0006-web-app-talks-only-to-the-gateway.md), [apps/web](apps/web/README.md)).
> - Check-In II live demo: [docs/checkin2/demo-script.md](docs/checkin2/demo-script.md).

## Setup

Requirements: Node.js 20 or newer, npm, git. Optional: Docker. [Claude Code](https://claude.com/claude-code) for the AI collaboration logging.

```bash
git clone https://github.com/Radhejha/MealMate.git mealmate
cd mealmate
npm install
cp .env.example .env      # then set SPOONACULAR_API_KEY and GEMINI_API_KEY (see the table)
```

`.env` is git-ignored. Never commit API keys. All services read the `.env` in the repository root; see [.env.example](.env.example) for every setting and its default.

| Setting | Default | Meaning |
| --- | --- | --- |
| `SPOONACULAR_API_KEY` | none | required while `RECIPE_SOURCE=spoonacular`; recipe-service does not start without it |
| `GEMINI_API_KEY` | none | required while `AI_SOURCE=gemini`; free key at https://aistudio.google.com/apikey |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Gemini model for the AI pick |
| `RECIPE_SOURCE` | `spoonacular` | `mock` = example recipes (no key, no quota) |
| `FOOD_SOURCE` | `openfoodfacts` | `mock` = example products (works offline) |
| `AI_SOURCE` | `gemini` | `mock` = rule-based pick (no key) |
| `CACHE_TTL_SECONDS` | `600` | how long Spoonacular, Open Food Facts and Gemini answers are cached |

Spoonacular's free plan allows 50 points per day, and one recipe search costs about 1.4 points. Repeated searches within 10 minutes come from the cache. The remaining quota is logged after every real call (`Spoonacular quota: used …, left …`). For a demo without quota, set `RECIPE_SOURCE=mock`, or use `npm run dev:mock` for everything.

## Run, test, build

| Command | What it does |
| --- | --- |
| `npm run dev` | Builds the shared packages, then starts the four services and the web app with automatic restart and readable logs, each line marked `[gateway]`, `[food]`, `[recipe]`, `[ai]` or `[web]`. Open http://localhost:5173 |
| `npm run dev:mock` | Same, but every service uses example data: no keys, no quota ([Quick start](#quick-start-without-api-keys)) |
| `npm run dev:demo` | Like `npm run dev`, but one stopped service does not stop the others: for the live demo of the fallback ([demo script](docs/checkin2/demo-script.md)) |
| `npm run dev:gateway`, `dev:food`, `dev:recipe`, `dev:ai`, `dev:web` | Starts one service on its own, e.g. to stop one during a demo and show how the gateway reacts |
| `npm test` | Runs all tests (vitest, the web app with React Testing Library) with one summary |
| `npm run build` | Compiles contracts → service-kit → services to `dist/`, then builds the web app (`apps/web/dist`) |
| `npm run typecheck` | Type-checks every workspace |

| Service | URL |
| --- | --- |
| web app | http://localhost:5173 (calls the gateway through `/api`) |
| gateway | http://localhost:4000 |
| food-service | http://localhost:4001 |
| recipe-service | http://localhost:4002 |
| ai-service | http://localhost:4003 |

**With Docker (optional):** `docker compose up --build` starts the web app (nginx, port 5173, `/api` proxied to the gateway) and the four services in containers on the same ports, and `docker compose down` stops them. API keys are taken from `.env`. Without keys: `RECIPE_SOURCE=mock FOOD_SOURCE=mock AI_SOURCE=mock docker compose up --build` (in bash; in PowerShell, set the three variables with `$env:...` first).

## Calling the services

Health of every service:

```bash
curl http://localhost:4000/health
# {"status":"ok","service":"gateway","version":"0.1.0","time":"2026-12-19T13:35:22.660Z"}
```

Create a meal plan through the gateway. The example request is in [docs/examples/meal-plan-request.json](docs/examples/meal-plan-request.json):

```bash
curl -X POST http://localhost:4000/meal-plan \
  -H "content-type: application/json" \
  -H "x-request-id: demo-1" \
  --data-binary @docs/examples/meal-plan-request.json
```

The request in the file:

```json
{
  "fridgeItems": [
    { "name": "chicken breast", "quantity": 300, "unit": "g" },
    { "name": "rice", "quantity": 200, "unit": "g" },
    { "name": "broccoli" },
    { "name": "greek yogurt", "barcode": "20047559" }
  ],
  "goal": { "mealType": "lunch", "targetKcal": 600, "maxKcal": 700, "minProteinG": 45 }
}
```

The answer is shortened below. It was recorded on 2026-12-23 with `npm run dev` and all three real APIs (Spoonacular, Open Food Facts, Gemini `gemini-3.5-flash-lite`). The recipes and the AI text can change over time. kcal and protein always come from Spoonacular.

```json
{
  "pick": { "recipeId": 649036, "why": "This recipe meets your protein goal and is close to your target calories while using rice and chicken from your fridge.", "tweak": "Add some broccoli from your fridge as a side.", "source": "gemini", "promptVersion": "pick-v1" },
  "candidates": [
    { "id": 634434, "title": "Basil Marinated Grilled Chicken", "kcal": 309, "proteinG": 48.3, "usedIngredients": ["chicken breasts"], "missingIngredients": ["garlic", "lightly basil leaves"], "imageUrl": "https://img.spoonacular.com/recipes/634434-312x231.jpg", "sourceUrl": "https://www.foodista.com/recipe/6FPGHLSQ/basil-marinated-grilled-chicken", "readyInMinutes": 45, "servings": 8 },
    { "id": 649036, "title": "Korean Candy Chicken", "kcal": 671, "proteinG": 56.9, "...": "..." },
    "..."
  ],
  "shoppingList": ["eggs", "soy sauce", "sesame seeds"],
  "products": [
    { "barcode": "20047559", "name": "Yogurt Greek Style", "brand": "Pilos", "quantity": "1 kg", "nutrientsPer100g": { "energyKcal": 121, "proteinG": 4.6, "carbohydratesG": 3.2, "fatG": 10, "sugarsG": 3.2, "fiberG": 0.5, "saltG": 0.1 }, "nutriScore": "c" }
  ],
  "meta": {
    "requestId": "live-1",
    "durationMs": 1348,
    "services": {
      "recipe-service": { "called": true, "durationMs": 333, "source": "real", "calls": 1 },
      "food-service": { "called": true, "durationMs": 167, "source": "real", "calls": 1 },
      "ai-service": { "called": true, "durationMs": 1012, "source": "real", "calls": 1 }
    },
    "warnings": []
  }
}
```

`meta.services.*.source` is `real` (external API called), `cache`, `mock` or `fallback`. recipe-service and food-service run in parallel, so the total is close to the slower of the two plus the AI. `products` holds the Open Food Facts data of the scanned items; unknown barcodes are left out.

If no recipe matches, the answer is `200` with `"pick": null`, empty lists and a `message`.

If Gemini or ai-service fails (down, too slow, bad key, quota, invalid answers), the answer is still `200`. It contains the rule-based pick with `"source": "fallback"` and a warning in `meta.warnings`. If Open Food Facts fails, the plan is made without that product, also with a warning. Only a recipe-service failure gives an error.

Errors use one shared format, and `service` names the service where the problem is (here: recipe-service, or a service called directly):

```json
{ "error": { "code": "UPSTREAM_UNAVAILABLE", "message": "recipe-service is not reachable at http://127.0.0.1:4002", "service": "recipe-service", "requestId": "demo-1" } }
{ "error": { "code": "UPSTREAM_AUTH_FAILED", "message": "Spoonacular rejected the API key (HTTP 401); check SPOONACULAR_API_KEY", "service": "recipe-service", "requestId": "demo-2" } }
```

| Code | HTTP | When |
| --- | --- | --- |
| `VALIDATION_ERROR` | 400 | invalid request |
| `PRODUCT_NOT_FOUND` | 404 | unknown barcode (`/products/:barcode`; skipped in `/meal-plan`) |
| `UPSTREAM_RATE_LIMITED` | 429 | too many requests to Spoonacular / Open Food Facts / Gemini |
| `UPSTREAM_AUTH_FAILED` | 502 | Spoonacular or Gemini rejected the API key |
| `UPSTREAM_INVALID_RESPONSE` | 502 | an API or service answered with invalid data |
| `UPSTREAM_ERROR` | 502 | a service answered with another error |
| `UPSTREAM_QUOTA_EXCEEDED` | 503 | the daily quota of Spoonacular or Gemini is used up |
| `UPSTREAM_UNAVAILABLE` | 503 | a service or API is not reachable |
| `UPSTREAM_TIMEOUT` | 504 | a service or API is too slow |

The `x-request-id` header is optional. It is returned in the response and appears in the log lines of every service that handled the request.

**Windows:** in PowerShell, write `curl.exe` instead of `curl` (in Windows PowerShell 5.1, `curl` is an alias for `Invoke-WebRequest`), and put the command on one line or end lines with a backtick instead of `\`. Or use PowerShell's own command:

```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:4000/meal-plan -ContentType "application/json" -InFile docs/examples/meal-plan-request.json
```

The individual services can be called directly too, for example `curl http://localhost:4001/products/20047559` (a real product from Open Food Facts) or `curl "http://localhost:4001/products/search?q=skyr"` (find products by name, max 5). All endpoints are listed in [docs/architecture/](docs/architecture/README.md#services).

## How the AI collaboration is logged

The course grades the AI-assisted process as well as the code, so every interaction with Claude Code in this repository is logged automatically. All of it is plain Node.js (no dependencies) and works on Windows, macOS and Linux.

### Hooks (automatic)

Configured in [.claude/settings.json](.claude/settings.json), which is committed, so they are active for anyone who opens the project in Claude Code (after a restart / once the project settings are trusted).

| Hook | Script | What it does |
| --- | --- | --- |
| `UserPromptSubmit` | [.claude/hooks/log-prompt.mjs](.claude/hooks/log-prompt.mjs) | Appends each prompt as one JSON line to `logs/prompts/YYYY-MM-DD.jsonl` (local date) with timestamp (ISO 8601 with offset), session id, prompt text, git branch and short commit hash. It never blocks a prompt: all errors are swallowed and it always exits 0. |
| `Stop`, `SessionEnd` | [.claude/hooks/save-transcript.mjs](.claude/hooks/save-transcript.mjs) | Copies the full session transcript to `logs/sessions/YYYY-MM-DD_<session_id>.jsonl` after every answer, overwriting it so it always holds the latest state. The date is the day the session started. |

**Redaction.** Before anything is written, both hooks (and the backfill script) replace with `[REDACTED]`: the values of `SPOONACULAR_API_KEY` and `GEMINI_API_KEY` from `.env`, Google API keys (strings starting with `AIza`), and `apiKey=...` / `key=...` query parameters. The shared code is in [.claude/hooks/lib/logging.mjs](.claude/hooks/lib/logging.mjs).

### Scripts

- `npm run log:backfill` ([scripts/backfill-transcripts.mjs](scripts/backfill-transcripts.mjs)) finds Claude Code transcripts of this project in `~/.claude/projects/*/*.jsonl`, including those written before the hooks existed (an entry's `cwd` must be inside this repository), and copies them into `logs/sessions/` with the same naming and redaction.
- `npm run log:export` ([scripts/export-prompt-dump.mjs](scripts/export-prompt-dump.mjs)) turns `logs/prompts/*.jsonl` into [docs/prompts/prompt-dump.md](docs/prompts/), grouped by day. Each prompt gets an annotation template (goal, technique, result). Annotations you write between the `annotation:start` / `annotation:end` markers are kept when the script runs again.

### `/diary` slash command

[.claude/commands/diary.md](.claude/commands/diary.md) adds `/diary` to Claude Code. It writes or updates `docs/diary/YYYY-MM-DD.md` for today from today's git log, today's prompt log and the current session, with the sections *What I did*, *Decisions and why*, *Problems and how they were solved*, *AI usage* and *Next steps*. The result is marked as a **draft** to be reviewed and edited by hand. Extra notes can be passed as arguments: `/diary focus on the zod error format`.

### Typical workflow

1. Work with Claude Code; prompts and transcripts are logged automatically.
2. At the end of the day: `/diary`, then review and edit the draft.
3. `npm run log:export`, then annotate the new prompts in `docs/prompts/prompt-dump.md`.
4. Commit the logs and docs together with the code.

## Repository layout

See [CLAUDE.md](CLAUDE.md) for the full folder map and the working rules for the AI assistant, and the README in each folder for details.
