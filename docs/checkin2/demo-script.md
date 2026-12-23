# Check-In II: 3-minute live demo

What to show: one request from the browser through the gateway to three services and three external APIs, made visible with the request id, and the system still working when the AI is gone.

## Before the demo (not part of the 3 minutes)

1. Check that `.env` contains `SPOONACULAR_API_KEY` and `GEMINI_API_KEY`. **Never show `.env` on screen.**
2. Start everything in **one** terminal:

   ```bash
   npm run dev:demo
   ```

   `dev:demo` is `npm run dev` without `--kill-others-on-fail`, so ai-service can be stopped on its own later. Wait for five `[gateway] [food] [recipe] [ai] [web]` blocks and `Server listening` / `Local: http://localhost:5173/`.
3. Open **http://localhost:5173** in the browser. Put the browser and the terminal side by side, and make the terminal font large.
4. Have a second terminal ready (PowerShell) for stopping ai-service.
5. Quota: each real search costs about 1.4 Spoonacular points (50 per day). Rehearse with `npm run dev:mock`, and do at most one real rehearsal on the demo day.
6. Plan B:
   - Spoonacular quota used up, or no network: stop and start `npm run dev:mock`. Everything works the same, with the "Example pick" badge.
   - Gemini overloaded: that is the fallback demo (step 4) happening for real. Point at it.

## The demo

| Time | Do | Say / point at |
| --- | --- | --- |
| 0:00–0:20 | Show the page. | "MealMate: you enter what's in your fridge and a meal goal, and get a recipe that fits. Behind it: a gateway and three microservices, each owning one API: Spoonacular, Open Food Facts, Gemini. The browser talks only to the gateway." |
| 0:20–1:00 | **My fridge:** type `chicken breast` + Enter, `rice` + Enter. Type `yogurt`, wait for the suggestions, pick one with the arrow keys + Enter. Enter the barcode `20047559` → Add. **My goal:** keep lunch / 600 / – / 45. Press **Find my meal**. | "The suggestions come from Open Food Facts, through the gateway. A barcode brings nutrition data." The answer takes about 1–2 s (1.3 s in the live check), so say before pressing: "recipes and products are fetched **in parallel**, then the AI chooses." |
| 1:00–1:30 | Result: the pick card. | The **AI pick** badge, then **kcal and protein come from Spoonacular, not from the AI**: the AI only chooses and writes *why* and *tweak*, validated with zod (ADR 0004). Below: the shopping list, the nutrition table of the scanned product, the other recipes. |
| 1:30–2:05 | Open **Under the hood**. | The request id (`web-…`), the total time, and per service time and source (`real`). "Total ≈ the slower of recipes and food, plus the AI: that is the parallel call." Copy the request id. **Terminal:** search for it (VS Code terminal: Ctrl+F; Windows Terminal: Ctrl+Shift+F). Every log line of that request shows it in brackets after the time and level, e.g. `[recipe] [21:59:54.705] INFO: [web-…] …`. Point at: `[recipe] … Spoonacular quota: used …, left …`, `[food] … looked up Open Food Facts`, `[ai] … Gemini gemini-3.5-flash-lite answered in … ms (… tokens)`. Press **Find my meal** again: the sources now say `cache`, and the time drops. |
| 2:05–2:45 | **Fallback.** In the second terminal, stop ai-service (see below). Press **Find my meal** again. | The **Fallback pick** badge and the warning "ai-service failed (UPSTREAM_UNAVAILABLE …); used the rule-based pick". In Under the hood: ai-service `fallback`. In the terminal: `[gateway] … ai-service failed, using the rule-based pick`. "The user still gets a plan with correct nutrition values. On 23 December Gemini really was overloaded for hours; that is why this exists (ADR 0005)." |
| 2:45–3:00 | Restart ai-service (see below). | "For graders: `npm run dev:mock` runs everything without any API key. There are tests for every service and the web app, and the decisions are in six ADRs." |

### Stop and restart ai-service

Windows PowerShell:

```powershell
# stop: only the process listening on port 4003
Stop-Process -Id (Get-NetTCPConnection -LocalPort 4003 -State Listen).OwningProcess -Force
# restart: tsx watch is still running and restarts the service when a file changes
(Get-Item services/ai-service/src/server.ts).LastWriteTime = Get-Date
```

macOS / Linux:

```bash
kill $(lsof -ti tcp:4003 -sTCP:LISTEN)
touch services/ai-service/src/server.ts
```

Both were tested on 23 December 2026 with `npm run dev:demo`. The other four processes kept running, and ai-service was listening again a few seconds after the touch. The touch changes only the file time, so git sees no change.

## If someone asks

- **Why a gateway?** One backend address for the browser, no CORS, and one place for orchestration and fallbacks (ADR 0001, ADR 0006).
- **What if Spoonacular fails?** Then there is nothing to plan. The page shows a friendly error naming `recipe-service` and the request id. Try it by stopping port 4002 the same way.
- **Prompt injection?** Recipe and product names go into a delimited, escaped data block that the system prompt marks as untrusted. The response schema only allows candidate ids (ADR 0004).
- **How do you know which data was real?** Every service sends an `x-data-source` header, and the gateway reports it per service in `meta`.
