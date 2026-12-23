import { z } from 'zod';

/** Kind of meal the user wants. */
export const MealTypeSchema = z.enum(['breakfast', 'lunch', 'dinner', 'snack']);
export type MealType = z.infer<typeof MealTypeSchema>;

/** Something the user has in the fridge, typed in or scanned. */
export const IngredientSchema = z.object({
  name: z.string().trim().min(1, 'Ingredient name must not be empty').max(100),
  quantity: z.number().positive().optional(),
  unit: z.string().trim().min(1).max(20).optional(),
  /** Set when the item was scanned. */
  barcode: z
    .string()
    .regex(/^\d{8,14}$/, 'Barcode must be 8 to 14 digits')
    .optional(),
});
export type Ingredient = z.infer<typeof IngredientSchema>;

/** What the meal should look like, e.g. "lunch, about 600 kcal, at least 45 g protein". */
export const MealGoalSchema = z
  .object({
    mealType: MealTypeSchema,
    targetKcal: z.number().int().positive().max(5000),
    maxKcal: z.number().int().positive().max(5000).optional(),
    minProteinG: z.number().nonnegative().max(500).optional(),
  })
  .refine((g) => g.maxKcal === undefined || g.maxKcal >= g.targetKcal, {
    message: 'maxKcal must be greater than or equal to targetKcal',
    path: ['maxKcal'],
  });
export type MealGoal = z.infer<typeof MealGoalSchema>;

/** Nutrients per 100 g. Open Food Facts data is often incomplete, so every value may be null. */
export const NutrientsPer100gSchema = z.object({
  energyKcal: z.number().nonnegative().nullable(),
  proteinG: z.number().nonnegative().nullable(),
  carbohydratesG: z.number().nonnegative().nullable(),
  fatG: z.number().nonnegative().nullable(),
  sugarsG: z.number().nonnegative().nullable(),
  fiberG: z.number().nonnegative().nullable(),
  saltG: z.number().nonnegative().nullable(),
});
export type NutrientsPer100g = z.infer<typeof NutrientsPer100gSchema>;

export const NutriScoreSchema = z.enum(['a', 'b', 'c', 'd', 'e']);
export type NutriScore = z.infer<typeof NutriScoreSchema>;

/** A packaged product, as known from its barcode. */
export const ProductSchema = z.object({
  barcode: z.string().regex(/^\d{8,14}$/, 'Barcode must be 8 to 14 digits'),
  name: z.string().min(1),
  brand: z.string().nullable(),
  /** Package size as printed, e.g. "500 g". */
  quantity: z.string().nullable().optional(),
  nutrientsPer100g: NutrientsPer100gSchema,
  nutriScore: NutriScoreSchema.nullable(),
});
export type Product = z.infer<typeof ProductSchema>;

/** A recipe that could be cooked with (some of) the fridge items. kcal and protein are per serving. */
export const RecipeCandidateSchema = z.object({
  id: z.number().int().positive(),
  title: z.string().min(1),
  kcal: z.number().nonnegative(),
  proteinG: z.number().nonnegative(),
  usedIngredients: z.array(z.string().min(1)),
  missingIngredients: z.array(z.string().min(1)),
  imageUrl: z.url().optional(),
  /** Link to the full recipe. */
  sourceUrl: z.url().optional(),
  readyInMinutes: z.number().int().positive().optional(),
  servings: z.number().positive().optional(),
});
export type RecipeCandidate = z.infer<typeof RecipeCandidateSchema>;

/**
 * Where a pick comes from:
 * - gemini   = chosen by the LLM
 * - mock     = AI_SOURCE=mock (example text, rule-based choice)
 * - fallback = rule-based, because the AI answer was invalid twice or ai-service failed
 */
export const PickSourceSchema = z.enum(['gemini', 'mock', 'fallback']);
export type PickSource = z.infer<typeof PickSourceSchema>;

/**
 * The chosen recipe with a short explanation and one tweak. The AI only chooses and explains:
 * kcal and protein always come from the recipe data (RecipeCandidate), never from the AI.
 */
export const AiPickSchema = z.object({
  recipeId: z.number().int().positive(),
  why: z.string().min(1).max(600),
  tweak: z.string().min(1).max(400),
  source: PickSourceSchema,
  /** Version of the prompt that produced the pick (e.g. "pick-v1"); null if no prompt was used. */
  promptVersion: z.string().min(1).nullable(),
});
export type AiPick = z.infer<typeof AiPickSchema>;

/** What the web app sends to the gateway. */
export const MealPlanRequestSchema = z.object({
  fridgeItems: z.array(IngredientSchema).min(1, 'At least one fridge item is required').max(50),
  goal: MealGoalSchema,
});
export type MealPlanRequest = z.infer<typeof MealPlanRequestSchema>;

/**
 * Response header set by food-, recipe- and ai-service: where the data came from.
 * real = external API, mock = *_SOURCE=mock, cache = in-memory cache, fallback = rule-based (ai-service).
 */
export const DATA_SOURCE_HEADER = 'x-data-source';
export const DataSourceSchema = z.enum(['real', 'mock', 'cache', 'fallback']);
export type DataSource = z.infer<typeof DataSourceSchema>;

/** Per downstream service: was it called, how long did it take, where did the data come from. */
export const ServiceCallMetaSchema = z.object({
  called: z.boolean(),
  /** Wall time; for food-service the longest of the parallel product calls. null if not called. */
  durationMs: z.number().int().nonnegative().nullable(),
  /** null if not called, or if the call failed before an answer (see warnings). */
  source: DataSourceSchema.nullable(),
  /** Number of HTTP calls (food-service: one per barcode). */
  calls: z.number().int().nonnegative(),
});
export type ServiceCallMeta = z.infer<typeof ServiceCallMetaSchema>;

export const MealPlanMetaSchema = z.object({
  requestId: z.string().min(1),
  /** Total time the gateway spent on the request. */
  durationMs: z.number().int().nonnegative(),
  services: z.object({
    'recipe-service': ServiceCallMetaSchema,
    'food-service': ServiceCallMetaSchema,
    'ai-service': ServiceCallMetaSchema,
  }),
  /** What was degraded, e.g. "ai-service failed (UPSTREAM_TIMEOUT); used the rule-based pick". */
  warnings: z.array(z.string().min(1)),
});
export type MealPlanMeta = z.infer<typeof MealPlanMetaSchema>;

/** What the gateway returns to the web app. */
export const MealPlanResponseSchema = z.object({
  /** null when no recipe matched the fridge items and the goal. */
  pick: AiPickSchema.nullable(),
  candidates: z.array(RecipeCandidateSchema),
  /** Ingredients missing for the picked recipe. */
  shoppingList: z.array(z.string().min(1)),
  /** Open Food Facts data of the scanned fridge items that were found (unknown barcodes are left out). */
  products: z.array(ProductSchema),
  /** A note for the user, e.g. why there is no pick. */
  message: z.string().min(1).optional(),
  /** How the plan was made: timings, data sources, warnings. */
  meta: MealPlanMetaSchema,
});
export type MealPlanResponse = z.infer<typeof MealPlanResponseSchema>;
