import { PickRequestSchema, PickResponseSchema, type AiPick, type MealGoal, type RecipeCandidate } from '@mealmate/contracts';
import { createService, parseInput, parseOutput, readPackageVersion } from '@mealmate/service-kit';
import type { Config } from './config.js';

export const SERVICE = 'ai-service' as const;
const VERSION = readPackageVersion(import.meta.url);

/**
 * PLACEHOLDER until Gemini is wired in: a simple deterministic pick, so the returned
 * recipe id always belongs to the candidates that were sent. Prefers candidates that meet
 * the goal (max kcal, min protein), then the one closest to the target kcal.
 */
function placeholderPick(goal: MealGoal, candidates: RecipeCandidate[]): AiPick {
  const fits = (c: RecipeCandidate) =>
    (goal.maxKcal === undefined || c.kcal <= goal.maxKcal) &&
    (goal.minProteinG === undefined || c.proteinG >= goal.minProteinG);
  const pool = candidates.some(fits) ? candidates.filter(fits) : candidates;
  const best = [...pool].sort(
    (a, b) => Math.abs(a.kcal - goal.targetKcal) - Math.abs(b.kcal - goal.targetKcal),
  )[0]!;
  return {
    recipeId: best.id,
    why: `Placeholder pick: "${best.title}" has ${best.kcal} kcal and ${best.proteinG} g protein, the closest match to your ${goal.mealType} goal of about ${goal.targetKcal} kcal.`,
    tweak: 'Placeholder tweak: add a side of vegetables for more fibre without many extra calories.',
  };
}

export function buildApp(config: Pick<Config, 'LOG_LEVEL'> & Partial<Pick<Config, 'LOG_PRETTY'>>) {
  const app = createService({ service: SERVICE, version: VERSION, logLevel: config.LOG_LEVEL, pretty: config.LOG_PRETTY });

  app.post('/pick', async (request) => {
    const input = parseInput(PickRequestSchema, request.body, 'request body');
    return parseOutput(PickResponseSchema, placeholderPick(input.goal, input.candidates));
  });

  return app;
}
