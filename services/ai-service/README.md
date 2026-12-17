# services/ai-service

Microservice that wraps **Google Gemini**: picks the best recipe candidate for the user's goal, explains the choice briefly and suggests one tweak.

Owns exactly one external API, exposes `GET /health`, validates input and output with the zod schemas from `packages/contracts`. Reads `GEMINI_API_KEY` and `GEMINI_MODEL` from `.env`.

_Placeholder: no code yet._
