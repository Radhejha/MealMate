import type { RecipeCandidate } from '@mealmate/contracts';

/** Fixed example data for RECIPE_SOURCE=mock (demo fallback without API key or quota). */
export const EXAMPLE_CANDIDATES: RecipeCandidate[] = [
  {
    id: 715538,
    title: 'Chicken and Rice Bowl with Broccoli',
    kcal: 610,
    proteinG: 48,
    usedIngredients: ['chicken breast', 'rice', 'broccoli'],
    missingIngredients: ['soy sauce', 'sesame seeds'],
  },
  {
    id: 642583,
    title: 'Greek Yogurt Chicken Wrap',
    kcal: 540,
    proteinG: 42,
    usedIngredients: ['chicken breast', 'greek yogurt'],
    missingIngredients: ['tortilla wraps', 'cucumber'],
  },
  {
    id: 716429,
    title: 'Egg Fried Rice',
    kcal: 520,
    proteinG: 21,
    usedIngredients: ['rice', 'eggs'],
    missingIngredients: ['spring onions', 'peas'],
  },
];
