# 0001. One microservice per external API, with a gateway as orchestrator

- Status: accepted
- Date: 2026-12-19

## Context

The course requires a microservice architecture and at least two external APIs. MealMate uses three: Open Food Facts (products and nutrition), Spoonacular (recipes) and Google Gemini (AI pick). The APIs differ in authentication (none, API key, API key), rate limits, latency (Gemini is much slower) and failure modes. The web app needs one combined answer: a pick, candidates and a shopping list.

## Decision

- **One service per external API:** `food-service` (Open Food Facts), `recipe-service` (Spoonacular), `ai-service` (Gemini). Each service owns its API completely: its key, its data mapping, its timeout and error handling. No other part calls that API.
- **A gateway** (backend-for-frontend) is the only entry point for the web app. It owns no external API. It orchestrates the calls for `POST /meal-plan`: recipes first, then the products of scanned items, then the AI pick. It combines the results.
- **The services are independent.** They do not call each other, only the gateway calls them, over HTTP with JSON.
- **Every service** exposes `GET /health`, uses the shared error format, and passes on the `x-request-id` header.

## Consequences

Good:
- Every API is wrapped in exactly one place. Replacing Spoonacular, or changing the Gemini prompt, touches one service only.
- API keys are separated: each service receives only its own key (see `docker-compose.yml`).
- Failures are isolated and visible. If one service is down, the gateway answers with an error that names it (e.g. `503`, `service: "recipe-service"`). The other services keep running.
- Each service can be developed, tested and demonstrated on its own (`npm run dev:recipe`, ...).

Harder:
- More moving parts than one server: four processes, four ports, network calls between them. `npm run dev` and Docker Compose hide most of this.
- Latency adds up along the call chain. Every call has a timeout, and ai-service gets a longer one (15 s instead of 5 s).
- Data crosses process boundaries, so the contracts must be shared and validated (see [ADR 0002](0002-typescript-fastify-zod-contracts.md)).

Alternatives considered:
- **One server (monolith) with three API client modules.** Simpler, but it does not meet the course's microservice requirement, and it would not isolate keys or failures.
- **The web app calls the services directly.** That needs no gateway, but it puts orchestration logic and several origins (CORS) in the browser.
- **Services call each other** (e.g. recipe-service calls ai-service). This hides the flow and creates coupling. With the gateway as the single orchestrator, the whole flow is in one function.

## AI involvement

The stack and the one-service-per-API architecture were first planned in a separate Claude chat on 17 December 2026, before coding started, and then given to Claude Code as the task. The split into gateway and three services, and the call order, were given in my prompt. Claude Code implemented the skeletons and the gateway orchestration, and proposed the details: an unknown barcode is skipped instead of failing the plan, ai-service gets a separate timeout, and the gateway checks that the AI's recipe id is one of the candidates.
