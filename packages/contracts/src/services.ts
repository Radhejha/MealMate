// Request/response contracts of the individual services (used between gateway and services).
import { z } from 'zod';
import {
  AiPickSchema,
  IngredientSchema,
  MealGoalSchema,
  ProductSchema,
  RecipeCandidateSchema,
} from './domain.js';

export const SERVICE_NAMES = ['gateway', 'food-service', 'recipe-service', 'ai-service'] as const;

/**
 * Response header set by food-, recipe- and ai-service: where the data came from.
 * real = external API, mock = *_SOURCE=mock, cache = in-memory cache, fallback = rule-based (ai-service).
 */
export const DATA_SOURCE_HEADER = 'x-data-source';
export const DataSourceSchema = z.enum(['real', 'mock', 'cache', 'fallback']);
export type DataSource = z.infer<typeof DataSourceSchema>;
export const ServiceNameSchema = z.enum(SERVICE_NAMES);
export type ServiceName = z.infer<typeof ServiceNameSchema>;

/** GET /health on every service. */
export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  service: ServiceNameSchema,
  version: z.string().min(1),
  time: z.iso.datetime({ offset: true }),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

// food-service: GET /products/:barcode
export const ProductParamsSchema = z.object({
  barcode: z.string().regex(/^\d{8,14}$/, 'Barcode must be 8 to 14 digits'),
});
export type ProductParams = z.infer<typeof ProductParamsSchema>;
export const ProductResponseSchema = ProductSchema;
export type ProductResponse = z.infer<typeof ProductResponseSchema>;

// food-service: GET /products/search?q=<name>
export const ProductSearchQuerySchema = z.object({
  q: z.string().trim().min(2, 'Search term must have at least 2 characters').max(100),
});
export type ProductSearchQuery = z.infer<typeof ProductSearchQuerySchema>;
export const ProductSearchResponseSchema = z.object({
  products: z.array(ProductSchema).max(5),
});
export type ProductSearchResponse = z.infer<typeof ProductSearchResponseSchema>;

// recipe-service: POST /recipes/search
export const RecipeSearchRequestSchema = z.object({
  ingredients: z.array(z.string().trim().min(1)).min(1, 'At least one ingredient is required').max(50),
  goal: MealGoalSchema,
  /** How many candidates to return (default 5). */
  number: z.number().int().min(1).max(10).default(5),
});
export type RecipeSearchRequest = z.input<typeof RecipeSearchRequestSchema>;
export const RecipeSearchResponseSchema = z.object({
  candidates: z.array(RecipeCandidateSchema),
});
export type RecipeSearchResponse = z.infer<typeof RecipeSearchResponseSchema>;

// ai-service: POST /pick
export const PickRequestSchema = z.object({
  goal: MealGoalSchema,
  fridgeItems: z.array(IngredientSchema).max(50),
  candidates: z.array(RecipeCandidateSchema).min(1, 'At least one candidate is required').max(20),
  /** Nutrition data of scanned products, if any. */
  products: z.array(ProductSchema).max(50).default([]),
});
export type PickRequest = z.input<typeof PickRequestSchema>;
export const PickResponseSchema = AiPickSchema;
export type PickResponse = z.infer<typeof PickResponseSchema>;
