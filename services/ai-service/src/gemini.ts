// Gemini client: POST /v1beta/models/{model}:generateContent with structured JSON output.
import { z } from 'zod';
import { AppError, fetchExternal } from '@mealmate/service-kit';

const API = 'Gemini';

// ---- response schema (only the fields we use) ----
const PartSchema = z.object({ text: z.string().optional(), thought: z.boolean().optional() });
export const GenerateContentResponseSchema = z.object({
  candidates: z
    .array(
      z.object({
        content: z.object({ parts: z.array(PartSchema).optional() }).optional(),
        finishReason: z.string().optional(),
      }),
    )
    .optional(),
  promptFeedback: z.object({ blockReason: z.string().optional() }).optional(),
  usageMetadata: z
    .object({
      promptTokenCount: z.number().optional(),
      candidatesTokenCount: z.number().optional(),
      thoughtsTokenCount: z.number().optional(),
      totalTokenCount: z.number().optional(),
    })
    .optional(),
  modelVersion: z.string().optional(),
});

/** Gemini's error body: { error: { code, message, status, details: [{ reason }] } } */
const GeminiErrorSchema = z.object({
  error: z.object({
    message: z.string().optional(),
    status: z.string().optional(),
    details: z.array(z.object({ reason: z.string().optional() }).loose()).optional(),
  }),
});

export interface Usage {
  promptTokens: number | null;
  outputTokens: number | null;
  thoughtsTokens: number | null;
  totalTokens: number | null;
}

export interface GenerateResult {
  /** The model's answer text, or null if it gave none (blocked, empty, ...). */
  text: string | null;
  /** Why there is no text, e.g. "finishReason=SAFETY". */
  noTextReason: string | null;
  usage: Usage;
  modelVersion: string | null;
  latencyMs: number;
}

export interface GenerateRequest {
  system: string;
  user: string;
  /** Gemini response schema (OpenAPI subset). */
  responseSchema: Record<string, unknown>;
}

export interface GeminiOptions {
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs: number;
  /** Max thinking tokens (default 512); -1 = model default. */
  thinkingBudget?: number;
}

function mapGeminiError(model: string) {
  return (status: number, body: unknown): AppError | undefined => {
    const parsed = GeminiErrorSchema.safeParse(body);
    const err = parsed.success ? parsed.data.error : undefined;
    const message = err?.message?.slice(0, 200) ?? '';
    const reasons = (err?.details ?? []).map((d) => d.reason).filter(Boolean);
    if (reasons.includes('API_KEY_INVALID') || (status === 400 && /api key/i.test(message)) || status === 401 || status === 403) {
      return new AppError('UPSTREAM_AUTH_FAILED', `${API} rejected the API key (HTTP ${status}); check GEMINI_API_KEY`);
    }
    if (status === 404) {
      return new AppError('CONFIG_ERROR', `${API} model "${model}" was not found (HTTP 404); check GEMINI_MODEL`);
    }
    if (status === 429) {
      return /per ?day|daily|PerDay/i.test(message)
        ? new AppError('UPSTREAM_QUOTA_EXCEEDED', `${API} daily quota is used up (HTTP 429); try again tomorrow or set AI_SOURCE=mock`)
        : new AppError('UPSTREAM_RATE_LIMITED', `${API} rate limit reached (HTTP 429); try again in a moment`);
    }
    if (status === 400) {
      return new AppError('UPSTREAM_ERROR', `${API} rejected the request (HTTP 400${err?.status ? ` ${err.status}` : ''})${message ? `: ${message}` : ''}`);
    }
    return undefined;
  };
}

export function createGeminiClient({ apiKey, baseUrl, model, timeoutMs, thinkingBudget = 512 }: GeminiOptions) {
  return {
    model,
    async generate({ system, user, responseSchema }: GenerateRequest): Promise<GenerateResult> {
      const url = new URL(`/v1beta/models/${encodeURIComponent(model)}:generateContent`, baseUrl);
      const body = {
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema,
          temperature: 0.4,
          // Thinking models can take 30 s+ by default; choosing 1 of a few recipes needs little reasoning.
          // -1 = leave it to the model.
          ...(thinkingBudget >= 0 ? { thinkingConfig: { thinkingBudget } } : {}),
        },
      };
      const started = performance.now();
      const { data } = await fetchExternal({
        api: API,
        url,
        method: 'POST',
        body,
        // The key goes in a header, never in the URL.
        headers: { 'x-goog-api-key': apiKey },
        timeoutMs,
        schema: GenerateContentResponseSchema,
        secrets: [apiKey],
        mapStatus: mapGeminiError(model),
      });
      const latencyMs = Math.round(performance.now() - started);

      const first = data.candidates?.[0];
      const text = (first?.content?.parts ?? [])
        .filter((p) => !p.thought && p.text)
        .map((p) => p.text)
        .join('')
        .trim();
      const noTextReason = text
        ? null
        : data.promptFeedback?.blockReason
          ? `blockReason=${data.promptFeedback.blockReason}`
          : first?.finishReason
            ? `finishReason=${first.finishReason}`
            : 'no candidates in the answer';
      const u = data.usageMetadata;
      return {
        text: text || null,
        noTextReason,
        usage: {
          promptTokens: u?.promptTokenCount ?? null,
          outputTokens: u?.candidatesTokenCount ?? null,
          thoughtsTokens: u?.thoughtsTokenCount ?? null,
          totalTokens: u?.totalTokenCount ?? null,
        },
        modelVersion: data.modelVersion ?? null,
        latencyMs,
      };
    },
  };
}
export type GeminiClient = ReturnType<typeof createGeminiClient>;
