// Loads the versioned prompt file and renders it for one pick request.
import fs from 'node:fs';
import type { PickRequest } from '@mealmate/contracts';

export const PROMPT_VERSION = 'pick-v1';

export interface PromptTemplate {
  version: string;
  system: string;
  user: string;
}

/** Read prompts/<version>.md (works from src/ and dist/) and split it into the System and User parts. */
export function loadPrompt(version = PROMPT_VERSION): PromptTemplate {
  const text = fs.readFileSync(new URL(`../prompts/${version}.md`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const section = (name: string) => {
    const m = text.match(new RegExp(`^## ${name}\\n([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, 'm'));
    if (!m?.[1]?.trim()) throw new Error(`Prompt ${version} has no "## ${name}" section`);
    return m[1].trim();
  };
  return { version, system: section('System'), user: section('User') };
}

type ParsedPickRequest = Omit<PickRequest, 'products'> & { products: NonNullable<PickRequest['products']> };

/**
 * The untrusted data block: JSON, with "<" escaped so no value can close the
 * <recipe_data> tag. Only the fields the model needs; no images or URLs.
 */
export function renderData(input: ParsedPickRequest): string {
  const data = {
    candidates: input.candidates.map((c) => ({
      id: String(c.id),
      title: c.title,
      kcal: c.kcal,
      proteinG: c.proteinG,
      usedIngredients: c.usedIngredients,
      missingIngredients: c.missingIngredients,
      ...(c.readyInMinutes ? { readyInMinutes: c.readyInMinutes } : {}),
    })),
    fridgeItems: input.fridgeItems.map((i) => i.name),
    products: input.products.map((p) => ({
      name: p.name,
      brand: p.brand,
      nutriScore: p.nutriScore,
      per100g: { kcal: p.nutrientsPer100g.energyKcal, proteinG: p.nutrientsPer100g.proteinG },
    })),
  };
  return JSON.stringify(data, null, 2).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
}

/** Fill the user template. */
export function renderUser(template: PromptTemplate, input: ParsedPickRequest): string {
  const { goal } = input;
  const values: Record<string, string> = {
    mealType: goal.mealType,
    targetKcal: String(goal.targetKcal),
    maxKcal: goal.maxKcal === undefined ? 'none' : `${goal.maxKcal} kcal per serving`,
    minProtein: goal.minProteinG === undefined ? 'none' : `${goal.minProteinG} g per serving`,
    candidateIds: input.candidates.map((c) => String(c.id)).join(', '),
    data: renderData(input),
  };
  return template.user.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
    const v = values[key];
    if (v === undefined) throw new Error(`Prompt ${template.version} uses unknown placeholder {{${key}}}`);
    return v;
  });
}
