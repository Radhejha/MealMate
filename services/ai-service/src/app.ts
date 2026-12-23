import { createHash } from 'node:crypto';
import {
  DATA_SOURCE_HEADER,
  PickRequestSchema,
  PickResponseSchema,
  ruleBasedPick,
  type AiPick,
  type DataSource,
} from '@mealmate/contracts';
import { createService, parseInput, parseOutput, readPackageVersion, TtlCache } from '@mealmate/service-kit';
import type { Config } from './config.js';
import { createGeminiClient } from './gemini.js';
import { pickWithGemini } from './picker.js';
import { loadPrompt } from './prompt.js';

export const SERVICE = 'ai-service' as const;
const VERSION = readPackageVersion(import.meta.url);

export function buildApp(config: Config) {
  const app = createService({ service: SERVICE, version: VERSION, logLevel: config.LOG_LEVEL, pretty: config.LOG_PRETTY });

  const gemini =
    config.AI_SOURCE === 'gemini' && config.GEMINI_API_KEY
      ? createGeminiClient({
          apiKey: config.GEMINI_API_KEY,
          baseUrl: config.GEMINI_BASE_URL,
          model: config.GEMINI_MODEL,
          timeoutMs: config.GEMINI_TIMEOUT_MS,
          thinkingBudget: config.GEMINI_THINKING_BUDGET,
        })
      : null;
  const prompt = loadPrompt();
  // Only valid AI picks are cached; fallbacks are not, so the next request tries the AI again.
  const cache = new TtlCache<AiPick>(config.CACHE_TTL_SECONDS * 1000);

  app.log.info(
    { source: config.AI_SOURCE, model: gemini?.model, promptVersion: prompt.version, cacheTtlSeconds: config.CACHE_TTL_SECONDS },
    config.AI_SOURCE === 'mock' ? 'AI_SOURCE=mock: rule-based pick with example text' : `using Gemini (${config.GEMINI_MODEL})`,
  );

  app.post('/pick', async (request, reply) => {
    const input = parseInput(PickRequestSchema, request.body, 'request body');
    let source: DataSource;
    let pick: AiPick;

    if (!gemini) {
      pick = ruleBasedPick(input.goal, input.candidates, 'mock');
      source = 'mock';
    } else {
      const key = createHash('sha256')
        .update(JSON.stringify({ model: gemini.model, prompt: prompt.version, goal: input.goal, c: input.candidates, f: input.fridgeItems, p: input.products }))
        .digest('hex');
      const hit = cache.get(key);
      if (hit) {
        pick = hit;
        source = 'cache';
        request.log.info({ recipeId: hit.recipeId }, 'pick served from cache (no Gemini call)');
      } else {
        const outcome = await pickWithGemini(input, gemini, prompt, request.log, {
          retryBackoffMs: config.GEMINI_RETRY_BACKOFF_MS,
        });
        pick = outcome.pick;
        if (outcome.fallbackReason) {
          source = 'fallback';
          request.log.warn({ reason: outcome.fallbackReason }, `no usable Gemini answer (${outcome.fallbackReason}), using the rule-based pick`);
        } else {
          source = 'real';
          cache.set(key, pick);
        }
      }
    }

    reply.header(DATA_SOURCE_HEADER, source);
    return parseOutput(PickResponseSchema, pick);
  });

  return app;
}
