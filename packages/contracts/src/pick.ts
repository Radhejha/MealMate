// Rule-based recipe pick: used by ai-service (AI_SOURCE=mock, or after two invalid AI answers)
// and by the gateway (when ai-service fails). Pure function, no I/O.
import type { AiPick, MealGoal, RecipeCandidate } from './domain.js';

/** True if the candidate stays within maxKcal and reaches minProteinG (when they are set). */
export function fitsGoal(goal: MealGoal, c: RecipeCandidate): boolean {
  return (
    (goal.maxKcal === undefined || c.kcal <= goal.maxKcal) &&
    (goal.minProteinG === undefined || c.proteinG >= goal.minProteinG)
  );
}

/**
 * The candidate closest to the target kcal, preferring candidates within the limits;
 * ties go to fewer missing ingredients. Throws if there are no candidates.
 */
export function chooseByRule(goal: MealGoal, candidates: RecipeCandidate[]): RecipeCandidate {
  if (candidates.length === 0) throw new Error('chooseByRule needs at least one candidate');
  const pool = candidates.some((c) => fitsGoal(goal, c)) ? candidates.filter((c) => fitsGoal(goal, c)) : candidates;
  return [...pool].sort(
    (a, b) =>
      Math.abs(a.kcal - goal.targetKcal) - Math.abs(b.kcal - goal.targetKcal) ||
      a.missingIngredients.length - b.missingIngredients.length,
  )[0]!;
}

/** Rule-based pick with a short generated explanation. Numbers come from the recipe data. */
export function ruleBasedPick(
  goal: MealGoal,
  candidates: RecipeCandidate[],
  source: 'mock' | 'fallback',
  promptVersion: string | null = null,
): AiPick {
  const best = chooseByRule(goal, candidates);
  const within = fitsGoal(goal, best) ? 'within your limits' : 'although no recipe meets all your limits';
  return {
    recipeId: best.id,
    why: `"${best.title}" is the closest match to your ${goal.mealType} goal of about ${goal.targetKcal} kcal, ${within}.`,
    tweak: 'Add a side of vegetables for more fibre without many extra calories.',
    source,
    promptVersion,
  };
}
