# services/recipe-service

Microservice that wraps **Spoonacular**: finds recipes for the available ingredients that fit a meal goal.

- Port: `4002` (`RECIPE_SERVICE_PORT`)
- `GET /health`
- `POST /recipes/search` with `RecipeSearchRequest { ingredients, goal }` → `RecipeSearchResponse { candidates }`
- Config: `SPOONACULAR_API_KEY` (optional for now; required once real calls are added)

**Status:** placeholder. It returns three fixed example candidates matching `@mealmate/contracts`. No calls to Spoonacular yet.

```bash
npm run dev -w @mealmate/recipe-service
npm test -w @mealmate/recipe-service
curl -X POST localhost:4002/recipes/search -H "content-type: application/json" \
  -d '{"ingredients":["chicken breast","rice"],"goal":{"mealType":"lunch","targetKcal":600}}'
```
