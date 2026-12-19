# services/food-service

Microservice that wraps **Open Food Facts**: product lookup by barcode, with nutrition data per 100 g and Nutri-Score.

- Port: `4001` (`FOOD_SERVICE_PORT`)
- `GET /health`
- `GET /products/:barcode` → `Product`. Barcode `00000000` always answers `404 NOT_FOUND`, so that path can be tried out.

**Status:** placeholder. It returns fixed example data matching `@mealmate/contracts`. No calls to Open Food Facts yet.

```bash
npm run dev -w @mealmate/food-service    # tsx watch
npm test -w @mealmate/food-service
curl localhost:4001/products/3017620422003
```
