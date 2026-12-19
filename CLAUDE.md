# CLAUDE.md

Guidance for Claude Code in this repository. Read this first in every session.

## Project

**MealMate** is a university project for the course *From Coding to Composing: Mash-Up Engineering with AI and APIs*. The course grades the code **and** the documented AI-assisted process.

Use case: users enter or scan the food they have, set a meal goal (for example "lunch, about 600 kcal, at least 45 g protein") and get

1. product and nutrition data for their food from **Open Food Facts** (barcode lookup),
2. recipes that fit the goal from **Spoonacular**,
3. an AI pick with a short explanation and one tweak from **Google Gemini**.

Course rules: a clearly defined use case, at least two external APIs, a microservice architecture, built primarily with generative AI tools.

## Architecture (planned)

npm workspaces monorepo, TypeScript everywhere, Node 20+.

```
apps/web  ──HTTP──>  services/gateway (Fastify, orchestrator / BFF)
                         ├──> services/food-service    ──> Open Food Facts
                         ├──> services/recipe-service  ──> Spoonacular
                         └──> services/ai-service      ──> Google Gemini
packages/contracts: shared zod schemas + types used by all of the above
```

## Folder map

| Path | Content |
| --- | --- |
| `apps/web/` | React + Vite + TypeScript frontend; talks only to the gateway |
| `services/gateway/` | Fastify orchestrator / backend-for-frontend |
| `services/food-service/` | Wraps Open Food Facts |
| `services/recipe-service/` | Wraps Spoonacular |
| `services/ai-service/` | Wraps Google Gemini |
| `packages/contracts/` | Shared zod schemas, inferred types, shared error format |
| `docs/architecture/decisions/` | ADRs (`NNNN-title.md`, template in the README) |
| `docs/diary/` | Daily diary `YYYY-MM-DD.md` (drafts via `/diary`) |
| `docs/prompts/` | `prompt-dump.md` (generated, annotated by hand) and prompt write-ups |
| `docs/reflection/` | Reflection on the AI-assisted process |
| `docs/course/` | Course material and context files |
| `logs/prompts/` | Raw prompt log, written by the `UserPromptSubmit` hook |
| `logs/sessions/` | Session transcripts, written by the `Stop`/`SessionEnd` hooks |
| `scripts/` | Repository helper scripts |
| `.claude/` | Project settings (hooks), hook scripts, slash commands |

## How to run things

Current state: service skeletons with placeholder data, no external API calls yet, no web app yet.

```bash
npm install
npm run dev            # build packages, then start all four services (tsx watch) with coloured prefixes
npm run dev:gateway    # start one service on its own (also dev:food, dev:recipe, dev:ai), e.g. to stop it in a demo
npm test               # build packages, then run all vitest tests (root vitest.config.ts, one summary)
npm run build          # contracts -> service-kit -> services (tsc to dist/)
npm run typecheck      # tsc --noEmit in every workspace
npm run log:backfill   # copy this project's Claude Code transcripts into logs/sessions/
npm run log:export     # regenerate docs/prompts/prompt-dump.md (keeps annotations)
```

Optional, with Docker: `docker compose up --build` builds one image per service (`services/*/Dockerfile`, build context = repo root, multi-stage, production deps only, `HOST=0.0.0.0`, healthcheck on `/health`) and publishes ports 4000–4003. API keys are passed from the root `.env`, and each service gets only its own. `npm run dev` stays the main way to run things.

`packages/contracts` and `packages/service-kit` are used from their built `dist/`. After changing them while `npm run dev` is running, run `npm run build:packages`; tsx then restarts the services.

Dev logs are pretty-printed with pino-pretty (`src/dev.ts` in each service sets `LOG_PRETTY=true`), one line per entry with the request id in front: `[13:30:51.415] INFO: [demo-3] incoming request POST /recipes/search`. Production and Docker log JSON. With `npm run dev`, one crashing service stops the others (`--kill-others-on-fail`); for a demo of a failing service, start the services one by one with the `dev:*` scripts and stop one of them.

Slash command: `/diary` writes or updates today's diary draft in `docs/diary/`.

Prompt and session logging runs automatically through the hooks in `.claude/settings.json`. Update this section when services and the web app get dev/build/test scripts.

## Rules for Claude (every session)

1. **Small steps.** Work in small, reviewable steps. After each finished step, propose a Conventional Commits message (`feat:`, `fix:`, `docs:`, `chore:`, `refactor:`, `test:` ...) and **commit only when the user says so**.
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
