// Spoonacular client: GET /recipes/complexSearch, response validation and mapping to RecipeCandidate.
import { z } from 'zod';
import type { MealGoal, MealType, RecipeCandidate } from '@mealmate/contracts';
import { AppError, fetchExternal } from '@mealmate/service-kit';

const API = 'Spoonacular';

// ---- response schema (only the fields we use; unknown fields are ignored) ----
const IngredientSchema = z.object({ name: z.string().min(1) });
const NutrientSchema = z.object({ name: z.string(), amount: z.number(), unit: z.string() });

export const ComplexSearchResultSchema = z.object({
  id: z.number().int().positive(),
  title: z.string().min(1),
  image: z.string().optional(),
  sourceUrl: z.string().optional(),
  readyInMinutes: z.number().optional(),
  servings: z.number().optional(),
  usedIngredients: z.array(IngredientSchema),
  missedIngredients: z.array(IngredientSchema),
  nutrition: z.object({ nutrients: z.array(NutrientSchema) }),
});
export const ComplexSearchResponseSchema = z.object({
  results: z.array(ComplexSearchResultSchema),
  totalResults: z.number().optional(),
});
export type ComplexSearchResult = z.infer<typeof ComplexSearchResultSchema>;

// ---- request ----
const SPOONACULAR_TYPE: Record<MealType, string> = {
  breakfast: 'breakfast',
  lunch: 'main course',
  dinner: 'main course',
  snack: 'snack',
};

/** Without maxKcal, allow up to 20 % above the target ("about 600 kcal"). */
export const KCAL_TOLERANCE = 1.2;

export interface SearchParams {
  ingredients: string[];
  goal: MealGoal;
  number: number;
}

/** Normalised query parameters; also used as the cache key. */
export function buildQuery({ ingredients, goal, number }: SearchParams): Record<string, string> {
  const names = [...new Set(ingredients.map((i) => i.trim().toLowerCase()).filter(Boolean))].sort();
  const query: Record<string, string> = {
    includeIngredients: names.join(','),
    type: SPOONACULAR_TYPE[goal.mealType],
    maxCalories: String(goal.maxKcal ?? Math.round(goal.targetKcal * KCAL_TOLERANCE)),
    number: String(number),
    sort: 'min-missing-ingredients',
    fillIngredients: 'true',
    addRecipeNutrition: 'true',
  };
  if (goal.minProteinG !== undefined) query.minProtein = String(Math.round(goal.minProteinG));
  return query;
}

// ---- mapping ----
const round = (n: number, digits = 0) => Math.round(n * 10 ** digits) / 10 ** digits;
const httpUrl = (s?: string) => (s && /^https?:\/\//.test(s) ? s : undefined);
const uniqueNames = (list: { name: string }[]) => [...new Set(list.map((i) => i.name.trim()).filter(Boolean))];

/** Map one Spoonacular result; returns null if calories or protein are missing. */
export function toCandidate(r: ComplexSearchResult): RecipeCandidate | null {
  const nutrient = (name: string) => r.nutrition.nutrients.find((n) => n.name === name)?.amount;
  const kcal = nutrient('Calories');
  const protein = nutrient('Protein');
  if (kcal === undefined || protein === undefined) return null;
  const candidate: RecipeCandidate = {
    id: r.id,
    title: r.title,
    kcal: round(kcal),
    proteinG: round(protein, 1),
    usedIngredients: uniqueNames(r.usedIngredients),
    missingIngredients: uniqueNames(r.missedIngredients),
  };
  const imageUrl = httpUrl(r.image);
  const sourceUrl = httpUrl(r.sourceUrl);
  if (imageUrl) candidate.imageUrl = imageUrl;
  if (sourceUrl) candidate.sourceUrl = sourceUrl;
  if (r.readyInMinutes && r.readyInMinutes > 0) candidate.readyInMinutes = Math.round(r.readyInMinutes);
  if (r.servings && r.servings > 0) candidate.servings = r.servings;
  return candidate;
}

// ---- client ----
export interface Quota {
  request: number | null;
  used: number | null;
  left: number | null;
}
export interface SearchResult {
  candidates: RecipeCandidate[];
  skipped: number;
  totalResults: number | null;
  quota: Quota;
}

const num = (v: string | null) => (v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);

export interface SpoonacularOptions {
  apiKey: string;
  baseUrl: string;
  timeoutMs: number;
}

export function createSpoonacularClient({ apiKey, baseUrl, timeoutMs }: SpoonacularOptions) {
  return {
    async search(query: Record<string, string>): Promise<SearchResult> {
      const url = new URL('/recipes/complexSearch', baseUrl);
      for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);

      const { data, headers } = await fetchExternal({
        api: API,
        url,
        // The key goes in a header, never in the URL (URLs end up in logs and proxies).
        headers: { 'x-api-key': apiKey },
        timeoutMs,
        schema: ComplexSearchResponseSchema,
        secrets: [apiKey],
        mapStatus: (status) => {
          if (status === 401 || status === 403) {
            return new AppError('UPSTREAM_AUTH_FAILED', `${API} rejected the API key (HTTP ${status}); check SPOONACULAR_API_KEY`);
          }
          if (status === 402) {
            return new AppError(
              'UPSTREAM_QUOTA_EXCEEDED',
              `${API} daily quota is used up (HTTP 402); try again tomorrow or set RECIPE_SOURCE=mock`,
            );
          }
          if (status === 429) {
            return new AppError('UPSTREAM_RATE_LIMITED', `${API} rate limit reached (HTTP 429); try again in a moment`);
          }
          return undefined;
        },
      });

      const mapped = data.results.map(toCandidate);
      const candidates = mapped.filter((c): c is RecipeCandidate => c !== null);
      return {
        candidates,
        skipped: mapped.length - candidates.length,
        totalResults: data.totalResults ?? null,
        quota: {
          request: num(headers.get('x-api-quota-request')),
          used: num(headers.get('x-api-quota-used')),
          left: num(headers.get('x-api-quota-left')),
        },
      };
    },
  };
}
export type SpoonacularClient = ReturnType<typeof createSpoonacularClient>;
