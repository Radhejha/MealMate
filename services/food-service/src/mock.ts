import type { Product } from '@mealmate/contracts';

/** Barcode that always answers 404 PRODUCT_NOT_FOUND in mock mode, to try out that path. */
export const UNKNOWN_BARCODE = '00000000';

/** Fixed example data for FOOD_SOURCE=mock (demo fallback, works offline). */
export function exampleProduct(barcode: string): Product {
  return {
    barcode,
    name: 'Skyr Natural',
    brand: 'Example Dairy',
    quantity: '500 g',
    nutrientsPer100g: {
      energyKcal: 63,
      proteinG: 11,
      carbohydratesG: 4,
      fatG: 0.2,
      sugarsG: 4,
      fiberG: 0,
      saltG: 0.1,
    },
    nutriScore: 'a',
  };
}

export const EXAMPLE_SEARCH_RESULTS: Product[] = [
  exampleProduct('4006040000003'),
  { ...exampleProduct('20047559'), name: 'Yogurt Greek Style', brand: 'Example Brand', quantity: '1 kg', nutriScore: 'c' },
];
