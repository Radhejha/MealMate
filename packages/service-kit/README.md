# @mealmate/service-kit

Shared Fastify setup for all MealMate services, so the rules in `CLAUDE.md` are implemented once:

| Export | What it does |
| --- | --- |
| `createService({ service, version, logLevel })` | Fastify instance with `GET /health`, request id handling, and error and not-found handlers that always return the shared `ErrorResponse` |
| `createService({ ..., pretty: true })` | Log with pino-pretty: one line per entry, `[requestId] message METHOD url -> status (ms)`. Falls back to JSON with a warning if pino-pretty is not installed (it is a root devDependency, so production installs and Docker images log JSON). |
| `startService(app, { host, port })` | Listen, and shut down cleanly on SIGINT/SIGTERM |
| `loadConfig` / `loadConfigOrExit(service, schema)` | Load the root `.env` with dotenv, validate the environment with zod, and stop with a readable list of problems. Empty values count as unset. |
| `baseConfigShape`, `port(default)` | Common config fields (`HOST`, `LOG_LEVEL`, `LOG_PRETTY`) and a port field |
| `parseInput(schema, data)` / `parseOutput(schema, data)` | Validate input (→ `VALIDATION_ERROR` 400) and output (→ `INTERNAL_ERROR` 500) with contract schemas |
| `AppError(code, message, { service })` | Throw this; the error handler turns it into an `ErrorResponse` |
| `callService({ service, baseUrl, path, body, requestId, timeoutMs, responseSchema })` | Call another **MealMate service** with a timeout, pass on `x-request-id` and validate the answer. Failures name the failing service: `UPSTREAM_TIMEOUT` 504, `UPSTREAM_UNAVAILABLE` 503, `UPSTREAM_INVALID_RESPONSE` 502 (contract broken), external-API codes from the service passed on unchanged (`PASS_THROUGH_CODES`), anything else `UPSTREAM_ERROR` 502 |
| `callServiceDetailed(...)` | Same as `callService`, but returns `{ data, headers, durationMs }` (the gateway reads `x-data-source` and the timing for `meta`) |
| `fetchExternal({ api, url, method?, body?, headers, timeoutMs, schema, mapStatus?, secrets? })` | Call an **external** API with a timeout and validate the JSON with zod. A `body` is sent as JSON with POST. Maps failures to `UPSTREAM_TIMEOUT`, `UPSTREAM_UNAVAILABLE`, `UPSTREAM_AUTH_FAILED` (401/403), `UPSTREAM_QUOTA_EXCEEDED` (402), `UPSTREAM_RATE_LIMITED` (429), `UPSTREAM_INVALID_RESPONSE` (not JSON / schema mismatch); `mapStatus` overrides per status, and `secrets` are removed from every error message |
| `TtlCache<V>(ttlMs, maxEntries)` | In-memory cache with TTL; `getOrLoad(key, load)` caches successes only and shares concurrent loads of the same key |
| `RateLimiter(limit, windowMs)` | Sliding-window limiter: `tryAcquire()` returns false when the limit is reached |
| `externalApiConfigShape`, `timeoutMs(default)` | `CACHE_TTL_SECONDS` (default 600) and a timeout field for services that call external APIs |
| `readPackageVersion(import.meta.url)` | The calling service's version from its `package.json` |

**Request id.** Each request gets the id from the `x-request-id` header (1–128 characters `A-Z a-z 0-9 . _ : -`) or a new UUID. The id is returned in the `x-request-id` response header, written as `requestId` in every log line together with `service`, and passed on by `callService`. A request can be followed across services with `grep '"requestId":"<id>"'`.

Build before use: `npm run build -w @mealmate/service-kit`. Tests: `npm test -w @mealmate/service-kit`.

**Error logging.** Expected errors (`AppError`: validation, not found, a downstream service down) are logged as one line with `code`, `failingService` and the root `cause` (e.g. `connect ECONNREFUSED 127.0.0.1:4002`), without a stack trace. Unexpected errors are logged with the full stack trace and answered with a generic `INTERNAL_ERROR`.
