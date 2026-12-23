// Ask Gemini to choose a recipe; validate the answer; retry once; fall back to the rule-based pick.
import { z } from 'zod';
import { ruleBasedPick, type AiPick, type PickRequest } from '@mealmate/contracts';
import { AppError } from '@mealmate/service-kit';
import type { FastifyBaseLogger } from 'fastify';
import type { GenerateRequest, GenerateResult, GeminiClient } from './gemini.js';
import { renderUser, type PromptTemplate } from './prompt.js';

type ParsedPickRequest = Omit<PickRequest, 'products'> & { products: NonNullable<PickRequest['products']> };

export const MAX_WHY_SENTENCES = 2;
export const MAX_TWEAK_SENTENCES = 1;

/** Gemini response schema (OpenAPI subset). recipeId is an enum of the candidate ids. */
export function responseSchemaFor(candidateIds: number[]): Record<string, unknown> {
  return {
    type: 'OBJECT',
    properties: {
      recipeId: { type: 'STRING', enum: candidateIds.map(String), description: 'id of the chosen candidate' },
      why: { type: 'STRING', description: 'at most 2 short sentences, no calorie or protein numbers' },
      tweak: { type: 'STRING', description: 'exactly 1 short sentence with one concrete change' },
    },
    required: ['recipeId', 'why', 'tweak'],
    propertyOrdering: ['recipeId', 'why', 'tweak'],
  };
}

/** Sentences = text pieces ending in . ! or ? followed by a space or the end ("56.3" is not a sentence end). */
export function countSentences(text: string): number {
  return text
    .trim()
    .split(/(?<=[.!?])\s+/)
    .filter((s) => s.trim().length > 0).length;
}

// The AI must not state nutrition numbers: they come from the recipe data only.
const NUTRITION_NUMBER =
  /\b\d+(?:[.,]\d+)?\s*(?:kcal|kilocalories?|calories|cal)\b|\b\d+(?:[.,]\d+)?\s*(?:g|grams?)\s+(?:of\s+)?protein\b/i;

const AiAnswerSchema = z.object({
  recipeId: z.union([z.string().regex(/^\d+$/), z.number().int()]).transform(Number),
  why: z.string().trim().min(1).max(400),
  tweak: z.string().trim().min(1).max(250),
});

/** Validate the model's text. Returns the pick or a list of problems (used as feedback for the retry). */
export function validateAnswer(
  text: string | null,
  noTextReason: string | null,
  candidateIds: number[],
): { ok: true; value: { recipeId: number; why: string; tweak: string } } | { ok: false; problems: string[] } {
  if (!text) return { ok: false, problems: [`the answer was empty (${noTextReason ?? 'no text'})`] };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, problems: ['the answer was not valid JSON'] };
  }
  const parsed = AiAnswerSchema.safeParse(json);
  if (!parsed.success) {
    return {
      ok: false,
      problems: parsed.error.issues.map((i) => `${i.path.join('.') || 'answer'}: ${i.message}`),
    };
  }
  const v = parsed.data;
  const problems: string[] = [];
  if (!candidateIds.includes(v.recipeId)) {
    problems.push(`recipeId ${v.recipeId} is not one of the allowed ids (${candidateIds.join(', ')})`);
  }
  if (countSentences(v.why) > MAX_WHY_SENTENCES) problems.push(`"why" has more than ${MAX_WHY_SENTENCES} sentences`);
  if (countSentences(v.tweak) > MAX_TWEAK_SENTENCES) problems.push(`"tweak" has more than ${MAX_TWEAK_SENTENCES} sentence`);
  if (NUTRITION_NUMBER.test(v.why) || NUTRITION_NUMBER.test(v.tweak)) {
    problems.push('"why" or "tweak" states calorie or protein numbers; leave all numbers out');
  }
  return problems.length ? { ok: false, problems } : { ok: true, value: v };
}

export interface PickOutcome {
  pick: AiPick;
  /** Gemini calls made for this pick (validation retry and 503 retry included). */
  attempts: number;
  /** Set when the rule-based fallback was used: why the AI could not be used. */
  fallbackReason?: string;
}

export interface PickOptions {
  /** Wait before the one retry after a Gemini 503 (overloaded). Default 1500 ms. */
  retryBackoffMs?: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const isOverloaded = (err: unknown) => err instanceof AppError && err.code === 'UPSTREAM_UNAVAILABLE';

/**
 * Up to 2 answers. An invalid answer (not JSON, wrong id, too long, nutrition numbers) is retried
 * once with the problems added to the prompt; if the second answer is invalid too, the rule-based
 * pick is returned with source "fallback".
 * A Gemini 503 (model overloaded, seen for real on 2026-12-23) is retried once after a short
 * backoff; a second 503 also gives the fallback. Other Gemini errors (bad key, quota, timeout ...)
 * are thrown as AppErrors; the gateway then uses its own rule-based fallback.
 */
export async function pickWithGemini(
  input: ParsedPickRequest,
  gemini: GeminiClient,
  prompt: PromptTemplate,
  log: FastifyBaseLogger,
  { retryBackoffMs = 1500 }: PickOptions = {},
): Promise<PickOutcome> {
  let calls = 0;
  let retried503 = false;
  const fallback = (reason: string): PickOutcome => ({
    pick: ruleBasedPick(input.goal, input.candidates, 'fallback', prompt.version),
    attempts: calls,
    fallbackReason: reason,
  });
  const generate = async (req: GenerateRequest): Promise<GenerateResult | null> => {
    for (;;) {
      calls++;
      try {
        return await gemini.generate(req);
      } catch (err) {
        if (!isOverloaded(err)) throw err;
        if (retried503) return null;
        retried503 = true;
        log.warn(
          { model: gemini.model, code: (err as AppError).code, retryInMs: retryBackoffMs },
          `Gemini is overloaded (HTTP 503), retrying once in ${retryBackoffMs} ms`,
        );
        await sleep(retryBackoffMs);
      }
    }
  };

  const ids = input.candidates.map((c) => c.id);
  const responseSchema = responseSchemaFor(ids);
  const baseUser = renderUser(prompt, input);
  let problems: string[] = [];

  for (let attempt = 1; attempt <= 2; attempt++) {
    const user =
      attempt === 1
        ? baseUser
        : `${baseUser}\n\nYour previous answer was rejected for these reasons:\n${problems.map((p) => `- ${p}`).join('\n')}\nAnswer again and follow all rules.`;
    const result = await generate({ system: prompt.system, user, responseSchema });
    if (!result) return fallback('Gemini answered HTTP 503 (overloaded) twice');
    const check = validateAnswer(result.text, result.noTextReason, ids);

    log.info(
      {
        model: gemini.model,
        modelVersion: result.modelVersion,
        promptVersion: prompt.version,
        attempt,
        latencyMs: result.latencyMs,
        promptTokens: result.usage.promptTokens,
        outputTokens: result.usage.outputTokens,
        thoughtsTokens: result.usage.thoughtsTokens,
        totalTokens: result.usage.totalTokens,
        valid: check.ok,
      },
      `Gemini ${gemini.model} answered in ${result.latencyMs} ms (attempt ${attempt}, ${result.usage.totalTokens ?? '?'} tokens)`,
    );

    if (check.ok) {
      return {
        pick: { ...check.value, source: 'gemini', promptVersion: prompt.version },
        attempts: calls,
      };
    }
    problems = check.problems;
    log.warn({ attempt, problems }, `Gemini answer rejected: ${problems.join('; ')}`);
  }

  return fallback(`two invalid answers: ${problems.join('; ')}`);
}
