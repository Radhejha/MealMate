# 0005. Parallel orchestration and graceful degradation in the gateway

- Status: accepted
- Date: 2026-12-23

## Context

`POST /meal-plan` needs three services:
- **recipe-service:** candidates from Spoonacular;
- **food-service:** product data from Open Food Facts, one call per scanned barcode;
- **ai-service:** the pick from Gemini.

Until now the gateway called them one after the other, and any failure ended the request with an error.

Two things are wrong with that:

1. **Time.** recipe-service and food-service need only the request, not each other's answer. Waiting for one before starting the other adds their durations together.
2. **Brittleness.** The three services do not matter equally. Without recipes there is nothing to plan. Without product data, the plan is just less detailed. Without the AI, the rule-based pick is still a correct answer with correct nutrition values. On 23 December 2026, Gemini was overloaded (HTTP 503 and timeouts, see [ADR 0004](0004-llm-integration-in-ai-service.md)), so this is a real case, not a theoretical one.

The client (web app, grader, demo) should also be able to see how a plan was made: how long each service took, and whether its data was real, from the cache, mock data or a fallback.

## Decision

1. **Parallel where there is no dependency.** The gateway starts the recipe-service call and all food-service calls (one per unique barcode) at the same time. It calls ai-service only once recipes and products are in, because the AI needs both. With real APIs the total time is about max(recipes, products) + AI instead of the sum.
2. **Degradation per service:**

   | Service fails | Result |
   | --- | --- |
   | recipe-service | error response as before (shared format, `service: "recipe-service"`, codes passed on per ADR 0003). The food calls are allowed to finish first. |
   | food-service, unknown barcode (`PRODUCT_NOT_FOUND`) | item skipped, info log, no warning (this is normal) |
   | food-service, any other error (down, timeout, rate limit, ...) | plan without that product's data, `200`, warning in `meta.warnings` |
   | ai-service (down, timeout, bad key, quota, contract break, unknown recipe id) | rule-based pick (`ruleBasedPick` from `packages/contracts`) with `source: "fallback"`, `200`, warning in `meta.warnings` |
   | no recipes found | `200`, `pick: null`, a message, ai-service not called |

   The rule-based pick is the same function that ai-service uses for its own fallback and for mock mode, so all three paths choose the same way.
3. **A `meta` block in every `MealPlanResponse`** (`MealPlanMetaSchema` in `packages/contracts`). This one is from the live check on 23 December 2026, with all APIs real:
   ```json
   "meta": {
     "requestId": "live-1",
     "durationMs": 1348,
     "services": {
       "recipe-service": { "called": true, "durationMs": 333, "source": "real", "calls": 1 },
       "food-service":   { "called": true, "durationMs": 167, "source": "real", "calls": 1 },
       "ai-service":     { "called": true, "durationMs": 1012, "source": "real", "calls": 1 }
     },
     "warnings": []
   }
   ```
   - `source` comes from the `x-data-source` response header that each service sets: `real`, `cache` or `mock`, plus `fallback` from ai-service. The gateway sets `fallback` itself when it had to replace the AI pick.
   - For food-service, `durationMs` is the longest of the parallel calls.
   - `source` and `durationMs` are `null` when a service was not called or failed.
4. **The found products are returned** in `products`, so the client can show the Open Food Facts nutrition data next to the recipes.
5. **Error answers stay unchanged.** They have no `meta`, because the shared error format is the same for every service.

## Consequences

Good:
- Faster plans: the food lookups no longer wait for Spoonacular.
- An AI or Open Food Facts outage no longer breaks the app. The user still gets recipes, a pick and a shopping list, and `meta` says honestly what was degraded.
- Graders and developers can see each service's timing and data source in every answer, without reading logs.

Harder:
- A `200` response can now be "partly degraded". Clients must look at `pick.source` and `meta.warnings` to tell an AI pick from a rule-based one. The web app will show a hint for this.
- A food-service failure was an error before and is now only a warning. This changes behaviour for clients that relied on the error. There are none yet.
- When recipe-service fails, the parallel food calls were wasted work. They are cheap and cached, and Open Food Facts has no quota.
- The gateway now contains a small piece of domain logic (the rule-based pick). It is shared code from `packages/contracts`, not a second implementation.

Alternatives considered:
- **Keep the calls sequential:** simpler logs, but slower, with no benefit.
- **Call food-service only after recipes, and only for ingredients used by the candidates:** fewer calls, but slower, and the AI uses product data for the tweak regardless of the candidates.
- **Fail the whole request on any service error:** clear, but a Gemini outage would take the whole app down, which is the failure seen on 23 December.
- **Fallback only inside ai-service:** not enough, because it does not help when ai-service itself is down or too slow.

## AI involvement

From my prompt:
- recipes and food in parallel;
- the `meta` block with request id, total duration, and duration and source per service;
- the AI fallback with a warning;
- recipe-service errors returned as before.

Claude Code proposed:
- also degrading gracefully when food-service fails (keeping "not found" as an info only);
- the `x-data-source` header as the way services report their source;
- the `calls` field and using the longest duration for parallel food calls;
- reusing one `ruleBasedPick` in contracts for mock, ai-service fallback and gateway fallback.

I accepted these as part of the one-go run.
