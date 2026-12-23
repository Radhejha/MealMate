# services/ai-service

Microservice that wraps **Google Gemini**: it picks the best recipe candidate for the meal goal, explains the choice briefly and suggests one tweak. Design and reasons: [ADR 0004](../../docs/architecture/decisions/0004-llm-integration-in-ai-service.md).

- Port: `4003` (`AI_SERVICE_PORT`)
- `GET /health`
- `POST /pick` with `PickRequest { goal, fridgeItems, candidates (1–20), products? }` → `AiPick { recipeId, why, tweak, source, promptVersion }`
- Response header `x-data-source`: `real` (Gemini answered), `cache`, `mock` or `fallback`

**How a pick is made** (`AI_SOURCE=gemini`, the default):
1. The prompt [prompts/pick-v1.md](prompts/pick-v1.md) is filled in. The goal goes into the user part. Candidates (id, title, kcal, protein, used/missing ingredients), fridge items and products go as JSON into a `<recipe_data>` block. The system part marks this block as untrusted data, and `<` and `>` are escaped so no value can close it.
2. Gemini `generateContent` is called. The key goes in the `x-goog-api-key` header. The request uses `responseMimeType: application/json` and a response schema in which `recipeId` is an enum of the candidate ids. The thinking budget is capped.
3. The answer is validated with zod:
   - the id must be a candidate;
   - `why` has at most 2 sentences and `tweak` exactly 1;
   - no calorie or protein numbers (the app shows Spoonacular's values, never the AI's).
4. An invalid answer is retried once, with the problems added to the prompt. A Gemini 503 (overloaded) is retried once after 1.5 s.
5. If that fails too, the result is the rule-based pick (closest to the target kcal within the limits) with `source: "fallback"`.
6. Other Gemini errors return the shared error format, and the gateway then uses its own fallback:

   | Gemini error | Code |
   | --- | --- |
   | bad key | `502 UPSTREAM_AUTH_FAILED` |
   | 429 per minute | `429 UPSTREAM_RATE_LIMITED` |
   | 429 per day | `503 UPSTREAM_QUOTA_EXCEEDED` |
   | timeout | `504 UPSTREAM_TIMEOUT` |
   | unknown model | `500 CONFIG_ERROR` |

Valid AI picks are cached (`CACHE_TTL_SECONDS`). The key includes the model, the prompt version and the whole input. Fallbacks are not cached. Every Gemini answer is logged at info level with model, model version, prompt version, attempt, latency and token usage. The key is never logged.

`AI_SOURCE=mock` (or `npm run dev:mock`) returns the rule-based pick with `source: "mock"`, without a key or network.

| Setting | Default | Meaning |
| --- | --- | --- |
| `AI_SOURCE` | `gemini` | `mock` = rule-based pick, no key |
| `GEMINI_API_KEY` | none | required when `AI_SOURCE=gemini`; the service does not start without it |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | any Gemini model id; an unknown one gives `CONFIG_ERROR` |
| `GEMINI_TIMEOUT_MS` | `12000` | per Gemini call (at most 2 calls plus the backoff, which stays below the gateway's 30 s) |
| `GEMINI_THINKING_BUDGET` | `512` | max thinking tokens per answer; `-1` = model default |
| `GEMINI_RETRY_BACKOFF_MS` | `1500` | wait before retrying after a 503 |
| `CACHE_TTL_SECONDS` | `600` | cache lifetime for valid AI picks |

**Changing the prompt:** do not edit a released version. Copy it to `prompts/pick-v2.md`, change it there and switch `PROMPT_VERSION` in [src/prompt.ts](src/prompt.ts). Every result carries `promptVersion`.

**Tests** never call Gemini. They stub `fetch` with answers in the real `generateContent` format: valid, wrong id, nutrition numbers, blocked, 503, bad key, 429, 404. They also check the recorded real answer in [test/fixtures/gemini-generatecontent.json](test/fixtures/). The input is [test/fixtures/pick-request.json](test/fixtures/pick-request.json): the recorded Spoonacular candidates plus the Open Food Facts product 20047559.

```bash
npm run dev:ai
npm test -w @mealmate/ai-service
```
