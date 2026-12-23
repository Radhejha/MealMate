import type { AiPick, MealPlanResponse, Product } from '@mealmate/contracts';

export const product: Product = {
  barcode: '20047559',
  name: 'Yogurt Greek Style',
  brand: 'Pilos',
  quantity: '1 kg',
  nutrientsPer100g: { energyKcal: 121, proteinG: 4.6, carbohydratesG: 3.2, fatG: 10, sugarsG: 3.2, fiberG: 0.5, saltG: 0.1 },
  nutriScore: 'c',
};

export const aiPick: AiPick = {
  recipeId: 649036,
  why: 'This recipe meets your protein goal and uses rice and chicken from your fridge.',
  tweak: 'Add some broccoli from your fridge as a side.',
  source: 'gemini',
  promptVersion: 'pick-v1',
};

/** Shaped like the real live-check answer of 2026-12-23 (shortened). */
export function planWith(pick: AiPick | null, overrides: Partial<MealPlanResponse> = {}): MealPlanResponse {
  return {
    pick,
    candidates: [
      {
        id: 649036,
        title: 'Korean Candy Chicken',
        kcal: 671,
        proteinG: 56.9,
        usedIngredients: ['rice', 'chicken breasts'],
        missingIngredients: ['eggs', 'soy sauce', 'sesame seeds'],
        imageUrl: 'https://img.spoonacular.com/recipes/649036-312x231.jpg',
        sourceUrl: 'https://www.foodista.com/recipe/example/korean-candy-chicken',
        readyInMinutes: 45,
      },
      { id: 730914, title: 'Basil Infused Balsamic Oven Baked Chicken', kcal: 544, proteinG: 56.3, usedIngredients: [], missingIngredients: ['tomato'] },
    ],
    shoppingList: ['eggs', 'soy sauce', 'sesame seeds'],
    products: [product],
    meta: {
      requestId: 'web-test-1',
      durationMs: 1348,
      services: {
        'recipe-service': { called: true, durationMs: 333, source: 'real', calls: 1 },
        'food-service': { called: true, durationMs: 167, source: 'cache', calls: 1 },
        'ai-service': { called: true, durationMs: 1012, source: pick?.source === 'fallback' ? 'fallback' : 'real', calls: 1 },
      },
      warnings: [],
    },
    ...overrides,
  };
}
