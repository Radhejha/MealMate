# services/food-service

Microservice that wraps **Open Food Facts**: product lookup by barcode, and nutrition data (kcal, protein, ...) for ingredients.

Owns exactly one external API, exposes `GET /health`, validates input and output with the zod schemas from `packages/contracts`.

_Placeholder: no code yet._
