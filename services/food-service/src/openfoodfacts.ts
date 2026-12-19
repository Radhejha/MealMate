// Open Food Facts client: product by barcode (API v2) and full-text search (search-a-licious),
// response validation and mapping to Product.
import { z } from 'zod';
import type { NutrientsPer100g, Product } from '@mealmate/contracts';
import { AppError, fetchExternal } from '@mealmate/service-kit';

const API = 'Open Food Facts';
export const FIELDS = 'code,product_name,brands,quantity,nutriscore_grade,nutriments';
export const SEARCH_PAGE_SIZE = 5;

// ---- response schemas (only the fields we use; unknown fields are ignored) ----
export const OffProductSchema = z.object({
  code: z.string().nullish(),
  product_name: z.string().nullish(),
  /** A comma-separated string in API v2, a list of tags ("xx:arla") in the search API. */
  brands: z.union([z.string(), z.array(z.string())]).nullish(),
  quantity: z.string().nullish(),
  nutriscore_grade: z.string().nullish(),
  /** Values are usually numbers, sometimes numeric strings. */
  nutriments: z.record(z.string(), z.unknown()).nullish(),
});
export type OffProduct = z.infer<typeof OffProductSchema>;

export const OffProductResponseSchema = z.object({
  status: z.number(),
  status_verbose: z.string().optional(),
  product: OffProductSchema.optional(),
});

export const OffSearchResponseSchema = z.object({
  hits: z.array(OffProductSchema),
});

// ---- mapping ----
const round = (n: number, digits: number) => Math.round(n * 10 ** digits) / 10 ** digits;

/** A nutrient value as a number, or null if missing or not a number. Never 0 for "missing". */
function nutrient(nutriments: Record<string, unknown> | null | undefined, key: string): number | null {
  const v = nutriments?.[key];
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function toNutrients(nutriments: Record<string, unknown> | null | undefined): NutrientsPer100g {
  const g = (key: string) => {
    const n = nutrient(nutriments, key);
    return n === null ? null : round(n, 2);
  };
  let kcal = nutrient(nutriments, 'energy-kcal_100g');
  if (kcal === null) {
    // Some products only have kJ; 1 kcal = 4.184 kJ.
    const kj = nutrient(nutriments, 'energy-kj_100g');
    kcal = kj === null ? null : kj / 4.184;
  }
  return {
    energyKcal: kcal === null ? null : round(kcal, 1),
    proteinG: g('proteins_100g'),
    carbohydratesG: g('carbohydrates_100g'),
    fatG: g('fat_100g'),
    sugarsG: g('sugars_100g'),
    fiberG: g('fiber_100g'),
    saltG: g('salt_100g'),
  };
}

function toBrand(brands: OffProduct['brands']): string | null {
  if (!brands) return null;
  const list = Array.isArray(brands)
    ? brands.map((b) => b.replace(/^[a-z]{2}:/, '').replace(/-/g, ' ')) // search API tags: "xx:western-family"
    : brands.split(',');
  const clean = [...new Set(list.map((b) => b.trim()).filter(Boolean))];
  return clean.length ? clean.join(', ') : null;
}

const NUTRI_SCORES = ['a', 'b', 'c', 'd', 'e'] as const;
function toNutriScore(grade: OffProduct['nutriscore_grade']): Product['nutriScore'] {
  const g = grade?.trim().toLowerCase();
  return NUTRI_SCORES.find((s) => s === g) ?? null; // "unknown", "not-applicable" -> null
}

/** Map an Open Food Facts product. Returns null if it has no usable barcode. */
export function toProduct(p: OffProduct, fallbackBarcode?: string): Product | null {
  const barcode = (p.code ?? fallbackBarcode ?? '').trim();
  if (!/^\d{8,14}$/.test(barcode)) return null;
  return {
    barcode,
    name: p.product_name?.trim() || `Unknown product (${barcode})`,
    brand: toBrand(p.brands),
    quantity: p.quantity?.trim() || null,
    nutrientsPer100g: toNutrients(p.nutriments),
    nutriScore: toNutriScore(p.nutriscore_grade),
  };
}

// ---- client ----
export interface OpenFoodFactsOptions {
  baseUrl: string;
  searchUrl: string;
  userAgent: string;
  timeoutMs: number;
}

export function createOpenFoodFactsClient({ baseUrl, searchUrl, userAgent, timeoutMs }: OpenFoodFactsOptions) {
  const headers = { 'user-agent': userAgent };
  return {
    /** The product, or null if Open Food Facts does not know the barcode. */
    async getProduct(barcode: string): Promise<Product | null> {
      const url = new URL(`/api/v2/product/${encodeURIComponent(barcode)}.json`, baseUrl);
      url.searchParams.set('fields', FIELDS);
      const { data } = await fetchExternal({
        api: API,
        url,
        headers,
        timeoutMs,
        schema: OffProductResponseSchema,
        // "product not found" comes as HTTP 404 with {status: 0}; let the body decide.
        mapStatus: (status) => (status === 404 ? null : undefined),
      });
      if (data.status !== 1 || !data.product) return null;
      const product = toProduct(data.product, barcode);
      if (!product) {
        throw new AppError('UPSTREAM_INVALID_RESPONSE', `${API} returned a product without a valid barcode for ${barcode}`);
      }
      return product;
    },

    /** Up to 5 products whose name matches `q`. */
    async search(q: string): Promise<Product[]> {
      const url = new URL('/search', searchUrl);
      url.searchParams.set('q', q);
      url.searchParams.set('page_size', String(SEARCH_PAGE_SIZE));
      url.searchParams.set('fields', FIELDS);
      const { data } = await fetchExternal({ api: API, url, headers, timeoutMs, schema: OffSearchResponseSchema });
      return data.hits
        .map((h) => toProduct(h))
        .filter((p): p is Product => p !== null)
        .slice(0, SEARCH_PAGE_SIZE);
    },
  };
}
export type OpenFoodFactsClient = ReturnType<typeof createOpenFoodFactsClient>;
