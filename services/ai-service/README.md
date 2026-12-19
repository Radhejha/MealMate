# services/ai-service

Microservice that wraps **Google Gemini**: picks the best recipe candidate for the goal, explains the choice briefly and suggests one tweak.

- Port: `4003` (`AI_SERVICE_PORT`)
- `GET /health`
- `POST /pick` with `PickRequest { goal, fridgeItems, candidates, products? }` → `AiPick { recipeId, why, tweak }`
- Config: `GEMINI_API_KEY`, `GEMINI_MODEL` (optional for now; required once real calls are added)

**Status:** placeholder. It makes a simple deterministic pick: among the candidates that meet max kcal and min protein, the one closest to the target kcal. The "why" and "tweak" are fixed texts. No calls to Gemini yet.

```bash
npm run dev -w @mealmate/ai-service
npm test -w @mealmate/ai-service
```
