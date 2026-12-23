# apps/web

The MealMate frontend: React 19 + Vite 8 + TypeScript + Tailwind CSS 4, on port `5173`.

Users enter or scan the food they have, set a meal goal (for example "lunch, about 600 kcal, at least 45 g protein") and get recipes plus a pick with a short explanation and one tweak. The web app talks **only to the gateway**, never to another service or an external API ([ADR 0006](../../docs/architecture/decisions/0006-web-app-talks-only-to-the-gateway.md)).

## How it talks to the backend

All calls go to `/api/...` on the web app's own origin:

| Web app calls | Forwarded to |
| --- | --- |
| `POST /api/meal-plan` | gateway `POST /meal-plan` (with an `x-request-id` like `web-mjx3k2-a1b2`) |
| `GET /api/products/search?q=` | gateway → food-service (suggestions while typing) |
| `GET /api/products/:barcode` | gateway → food-service (adding by barcode) |

- In development, the **Vite dev proxy** (`vite.config.ts`) forwards `/api/*` to `http://127.0.0.1:4000` without the `/api` prefix (`GATEWAY_URL` overrides the target). In Docker, **nginx** does the same ([nginx.conf](nginx.conf)). The browser sees one origin, so no CORS is needed.
- Types and schemas come from `@mealmate/contracts`. The request is validated with `MealPlanRequestSchema` before it is sent, and every answer is validated before it is shown ([src/api.ts](src/api.ts)).

## The page

- **My fridge:** add chips by typing a name, or by entering a barcode.
  - While you type, up to 5 product suggestions from Open Food Facts are shown. Use the arrow keys and Enter, or click one.
  - Choosing a product keeps the typed word as the ingredient name (better for the recipe search) and adds the product's barcode (for its nutrition data).
  - A barcode is looked up first; an unknown one shows a message.
- **My goal:** meal type, target kcal, optional max kcal, min protein. The defaults are lunch, 600, none, 45.
- **Find my meal:** a loading state while the gateway works, then the result:
  - the pick card (image, title, kcal and protein from Spoonacular, the AI's why and tweak) with a badge: **AI pick** (Gemini), **Fallback pick** (rule-based, when the AI failed) or **Example pick** (mock mode);
  - the shopping list, the nutrition table of the scanned products, and the other recipes as small cards;
  - **Under the hood** (collapsed by default), the `meta` block: request id, total time, and per service its time, data source (real / cache / mock / fallback) and number of calls.
- **Errors:** a friendly message, plus the failing service, the error code and the request id. Warnings from `meta` (e.g. "ai-service failed … used the rule-based pick") are shown as a small notice above the result.
- **Accessibility:**
  - every field has a label;
  - the product search is a keyboard-usable ARIA combobox;
  - the chips have "Remove …" buttons;
  - results are announced through `aria-live`, and errors use `role="alert"`;
  - there is a visible focus outline, and text colours meet WCAG AA contrast.

## Commands

```bash
npm run dev            # from the repo root: all services + web, then open http://localhost:5173
npm run dev:mock       # same with example data, no keys
npm run dev:web        # only the web app (the gateway must run separately)
npm test -w @mealmate/web     # vitest + React Testing Library (jsdom), API mocked
npm run build -w @mealmate/web  # type check + production build to dist/
```

All dependencies are `devDependencies`: the result is a static bundle, and nothing from `node_modules` is needed at runtime.
