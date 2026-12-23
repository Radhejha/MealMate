# services/food-service

Microservice that wraps **Open Food Facts**: product lookup by barcode and product search by name, with nutrition data per 100 g and Nutri-Score.

- Port: `4001` (`FOOD_SERVICE_PORT`)
- `GET /health`
- `GET /products/:barcode` → `Product`
- `GET /products/search?q=<name>` → `ProductSearchResponse { products }` (max 5), to find products without a barcode

## How it works

- **Barcode:** `GET https://world.openfoodfacts.org/api/v2/product/{barcode}.json?fields=code,product_name,brands,quantity,nutriscore_grade,nutriments`
- **Search:** `GET https://search.openfoodfacts.org/search?q=<name>&page_size=5&fields=...` (the newer search API; faster than the old `cgi/search.pl`)
- **User-Agent:** every request sends `User-Agent: MealMate/0.1 (university student project)`, as Open Food Facts asks. It contains no personal data.
- **Validation:** responses are validated with zod (`src/openfoodfacts.ts`; unknown fields are ignored).
- **Mapping to `Product`:**
  - kcal, protein, carbohydrates, fat, sugar, fiber and salt per 100 g;
  - **missing values become `null`, never `0`**;
  - kcal is computed from kJ when only kJ is given;
  - brand (search-API tags like `xx:arla` are cleaned up), quantity, and Nutri-Score `a`–`e` (`unknown` → `null`).
- **Not found:** Open Food Facts answers with HTTP 404 and `status: 0`; an invalid barcode answers with HTTP 200 and `status: 0`. Both become **`404 PRODUCT_NOT_FOUND`**. The gateway skips such items.
- **Data source:** the response header `x-data-source` is `real`, `cache` or `mock` (shown by the gateway in `meta`).
- **Cache:** products, "not found" answers and searches are cached in memory for `CACHE_TTL_SECONDS` (default 600). Searches are cached case-insensitively.
- **Rate limits:** Open Food Facts allows 100 product reads and 10 searches per minute. The service enforces this itself and answers `429 UPSTREAM_RATE_LIMITED` before calling Open Food Facts. Cache hits do not count.

## Errors

| Situation | Code | HTTP |
| --- | --- | --- |
| unknown or invalid barcode | `PRODUCT_NOT_FOUND` | 404 |
| own rate limit reached, or Open Food Facts 429 | `UPSTREAM_RATE_LIMITED` | 429 |
| Open Food Facts 5xx or not reachable | `UPSTREAM_UNAVAILABLE` | 503 |
| no answer within `OFF_TIMEOUT_MS` | `UPSTREAM_TIMEOUT` | 504 |
| not JSON, or missing required fields | `UPSTREAM_INVALID_RESPONSE` | 502 |
| invalid barcode format / search term shorter than 2 characters | `VALIDATION_ERROR` | 400 |

## Config

| Variable | Default | Meaning |
| --- | --- | --- |
| `FOOD_SOURCE` | `openfoodfacts` | `openfoodfacts` = real API, `mock` = fixed example data (works offline; barcode `00000000` → 404) |
| `OFF_USER_AGENT` | `MealMate/0.1 (university student project)` | sent with every request |
| `OFF_TIMEOUT_MS` | `6000` | timeout for Open Food Facts (keep below the gateway's `DOWNSTREAM_TIMEOUT_MS`) |
| `OFF_PRODUCT_RATE_LIMIT_PER_MIN` | `100` | product lookups per minute |
| `OFF_SEARCH_RATE_LIMIT_PER_MIN` | `10` | searches per minute |
| `OFF_BASE_URL`, `OFF_SEARCH_URL` | official URLs | for tests and proxies |
| `CACHE_TTL_SECONDS` | `600` | cache lifetime, `0` = no cache |

## Run and test

```bash
npm run dev:food
npm test -w @mealmate/food-service    # never calls Open Food Facts: uses test/fixtures/ and a mocked fetch
curl localhost:4001/products/20047559
curl "localhost:4001/products/search?q=skyr"
```

`test/fixtures/` contains real Open Food Facts responses recorded on 2026-12-19: a product, "not found", an invalid code, and a search.
