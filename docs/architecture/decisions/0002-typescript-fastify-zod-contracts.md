# 0002. TypeScript, Fastify and shared zod contracts

- Status: accepted
- Date: 2026-12-19

## Context

Four backend services and a web app exchange JSON. Data from outside (user input, external APIs, other services) cannot be trusted. Type errors between services only show up at runtime, unless the types are shared and the data is checked. The project is built mostly with generative AI tools, so mistakes in generated code must be caught early, by the compiler and by tests. Everything must run on Windows, macOS and Linux with Node 20+.

## Decision

- **TypeScript everywhere** (strict mode, ES modules, `NodeNext`), in one **npm workspaces** monorepo. `tsc` builds to `dist/`, `tsx watch` runs the services in development, and `vitest` runs the tests.
- **Fastify 5** as the HTTP framework for all services. Its built-in pino logger supplies the per-request logging with request id, `inject()` allows tests without opening ports, and the framework is small and fast.
- **zod 4 schemas in `packages/contracts`** are the single source of truth for every request, response and the shared `ErrorResponse`. TypeScript types are inferred from the schemas (`z.infer`), so types and runtime checks cannot drift apart. Services validate their input **and** output with these schemas. The gateway also validates every answer it receives.
- **Shared service code in `packages/service-kit`:** health route, request id handling, error handler, config loading with zod, and an HTTP client with timeouts. The rules from `CLAUDE.md` are then implemented once instead of four times. `contracts` itself stays free of server code, so the web app can use it too.
- The two packages are built to `dist/` and imported by name (`@mealmate/contracts`, `@mealmate/service-kit`). The root scripts build them first.

## Consequences

Good:
- A contract change fails the build in every place that uses it, and invalid data is rejected at the edge of each service with a readable `VALIDATION_ERROR`.
- Every service behaves the same way (health, errors, logs, config errors), because the behaviour lives in one package with its own tests.
- Tests run fast without real ports (`app.inject`). The gateway is tested with the downstream services mocked.

Harder:
- The shared packages must be built before the services can use them (`npm run build:packages`; done automatically by `npm run dev`, `npm test` and `npm run build`).
- A breaking contract change affects every workspace at once. That is intended, but it means updating several services in one step.
- The newest major versions were chosen (TypeScript 7, zod 4, Fastify 5, vitest 5). There are fewer examples online than for older versions. For example, Fastify 5.12 deprecated `requestIdLogLabel` in favour of `logController`.

Alternatives considered:
- **Express:** more widely known, but it has no built-in structured logger and no `inject()` testing, and needs more middleware to do the same.
- **JSON Schema / OpenAPI first, with generated types:** strong for public APIs, but more tooling. zod gives types and validation from one TypeScript definition, which is enough for an internal API.
- **Copying the shared code into every service:** no build step for packages, but four copies of the error handling would drift apart.

## AI involvement

The stack and the one-service-per-API architecture were first planned in a separate Claude chat on 17 December 2026, before coding started, and then given to Claude Code as the task. The stack (TypeScript, Fastify, zod, shared contracts) was given in my prompt. Claude Code proposed the separate `service-kit` package, the per-service port variables (`GATEWAY_PORT`, ...) and the `parseInput` / `parseOutput` split: an invalid request is a 400, a response that breaks the contract is a 500.
