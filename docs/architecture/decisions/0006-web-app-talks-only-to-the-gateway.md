# 0006. The web app talks only to the gateway (BFF)

- Status: accepted
- Date: 2026-12-23

## Context

The web app (`apps/web`, React + Vite) needs three things from the backend:
- a meal plan (`POST /meal-plan`);
- product suggestions while the user types;
- a product lookup by barcode.

The last two are food-service features (`GET /products/search`, `GET /products/:barcode`). The browser could call food-service directly, or even Open Food Facts, which needs no key.

Every extra address the browser talks to has costs:
- it needs CORS headers and its own error handling;
- it must be known to the frontend (ports, URLs per environment);
- in the case of Open Food Facts, it bypasses food-service's cache, rate limit, zod validation and error codes ([ADR 0003](0003-integration-of-external-apis.md)).

ADR 0001 already made the gateway the only orchestrator. This ADR settles the frontend side.

## Decision

1. **The web app calls only the gateway.** It never calls food-, recipe- or ai-service, and never an external API. Everything goes through one small client, `apps/web/src/api.ts`.
2. **The gateway forwards the product routes** `GET /products/search?q=` and `GET /products/:barcode` to food-service, with the following rules:
   - the input is validated in the gateway;
   - the request id is passed on;
   - external-API errors are passed on unchanged (ADR 0003);
   - an unknown barcode stays `404 PRODUCT_NOT_FOUND` with `service: "food-service"`.

   The gateway does no orchestration for these routes. It is a thin pass-through, so the browser has one backend address.
3. **Same origin, no CORS.** The web app calls relative URLs under `/api`:
   - in development the Vite dev proxy forwards `/api/*` to `http://127.0.0.1:4000` (`GATEWAY_URL`) and removes the prefix;
   - in Docker, nginx in the web image does the same towards `gateway:4000`.

   The gateway itself has no CORS configuration.
4. **Shared contracts in the browser.** The web app imports types and zod schemas from `@mealmate/contracts`. It validates the request before sending it (`MealPlanRequestSchema`) and validates every answer (`MealPlanResponseSchema`, ...). It shows the shared `ErrorResponse` in a friendly way: a message by error code, plus the failing service and the request id.
5. **Request ids from the browser.** Every meal-plan request carries an `x-request-id` like `web-mjx3k2-a1b2`. The id is shown in the loading state, in the "Under the hood" panel and in error messages, so a request can be found in the logs of every service.

## Consequences

Good:
- One backend address for the frontend, no CORS, and no ports or service URLs in the browser.
- food-service keeps its cache, rate limit and validation for every product request, including the suggestions while typing.
- The same error format and the same request id cover browser, gateway and services, which is visible in the live demo.
- Swapping or splitting a service later does not touch the web app.

Harder:
- The gateway gets two more routes that only forward. That is a small amount of code, and it is tested.
- Each product suggestion takes one more hop (browser → gateway → food-service). It is a local hop between processes on the same host (not measured separately), and the results are cached in food-service.
- In production the web app depends on a reverse proxy (nginx) for `/api`. That is the usual setup, and it is part of the web image.

Alternatives considered:
- **Browser calls food-service directly for suggestions:** rejected. It needs CORS on food-service, a second backend URL in the frontend, and it breaks the "gateway only" rule from ADR 0001.
- **Browser calls Open Food Facts directly:** rejected. It bypasses the cache, the rate limit, the validation and the error codes, and the client would see Open Food Facts' raw format.
- **CORS on the gateway instead of a proxy:** it works, but it needs per-environment origins. The proxy is simpler and is the same in development and Docker.

## AI involvement

From my prompt:
- the web app talks only to the gateway;
- the two product routes in the gateway;
- the Vite proxy for `/api`, so no CORS is needed;
- nginx in Docker with `/api` proxied;
- types from `@mealmate/contracts`.

Claude Code proposed:
- validating the answers in the browser with the same zod schemas;
- the readable `web-…` request ids shown in the UI;
- keeping `PRODUCT_NOT_FOUND` as a 404 through the gateway;
- the nginx read timeout above the gateway's AI timeout;
- making all web dependencies `devDependencies`, so the service images built with `npm ci --omit=dev` do not install React.
