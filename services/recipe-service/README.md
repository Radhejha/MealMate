# services/recipe-service

Microservice that wraps **Spoonacular**: finds recipes for the available ingredients that fit a meal goal (meal type, calories, minimum protein).

Owns exactly one external API, exposes `GET /health`, validates input and output with the zod schemas from `packages/contracts`. Reads `SPOONACULAR_API_KEY` from `.env`.

_Placeholder: no code yet._
