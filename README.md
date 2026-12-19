# MealMate

**Cook what you have, hit your meal goal.**

MealMate is a web app where you enter or scan the food you have at home, say what kind of meal you want (for example *"lunch, about 600 kcal, at least 45 g protein"*), and get recipes that fit, plus an AI pick with a short explanation and one tweak to make it fit even better.

It is a university project for the course *From Coding to Composing: Mash-Up Engineering with AI and APIs*. It mashes up three external APIs in a microservice architecture and is built primarily with generative AI tools. The AI-assisted process is documented as part of the project.

| External API | Used for |
| --- | --- |
| [Open Food Facts](https://world.openfoodfacts.org/data) | Barcode lookup and nutrition data |
| [Spoonacular](https://spoonacular.com/food-api) | Recipes that fit the ingredients and the meal goal |
| [Google Gemini](https://ai.google.dev/) | AI pick, short explanation and a tweak |

## Repository

GitHub (private): <https://github.com/Radhejha/MealMate>

## Architecture (planned)

npm workspaces monorepo, TypeScript everywhere.

```
apps/web  ──>  services/gateway (Fastify, orchestrator / BFF)
                   ├──> services/food-service    ──> Open Food Facts
                   ├──> services/recipe-service  ──> Spoonacular
                   └──> services/ai-service      ──> Google Gemini
packages/contracts: shared zod schemas and types
```

Each service owns exactly one external API, exposes `GET /health`, validates its input and output with the shared zod schemas and returns errors in one shared JSON format. Design decisions are recorded as ADRs in [docs/architecture/decisions/](docs/architecture/decisions/).

> Status: repository foundation only. No app code yet.

## Setup

Requirements: Node.js 20 or newer, npm, git. [Claude Code](https://claude.com/claude-code) for the AI collaboration logging.

```bash
git clone https://github.com/Radhejha/MealMate.git mealmate
cd mealmate
cp .env.example .env      # then fill in SPOONACULAR_API_KEY, GEMINI_API_KEY, GEMINI_MODEL
npm install               # once the workspaces contain packages
```

`.env` is git-ignored. Never commit API keys.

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

See [CLAUDE.md](CLAUDE.md) for the full folder map and the working rules for the AI assistant.
