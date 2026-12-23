import type { z } from 'zod';
import { AppError, formatZodIssues } from './errors.js';

export interface ExternalRequest<S extends z.ZodType> {
  /** Name of the external API, used in error messages, e.g. "Spoonacular". */
  api: string;
  url: URL;
  /** Default GET; POST sends `body` as JSON. */
  method?: 'GET' | 'POST';
  body?: unknown;
  headers?: Record<string, string>;
  timeoutMs: number;
  /** The response body must match this schema (unknown extra fields are fine). */
  schema: S;
  /**
   * Turn an HTTP status (and parsed body, if any) into an error. Called for every non-2xx
   * status before the default mapping; return undefined to use the default.
   * Return `null` to accept the status and validate the body as usual (e.g. a 404 whose
   * body says "not found" and is handled by the caller).
   */
  mapStatus?: (status: number, body: unknown) => AppError | null | undefined;
  /** Values that must never appear in an error message (e.g. the API key). */
  secrets?: string[];
}

export interface ExternalResponse<T> {
  data: T;
  status: number;
  headers: Headers;
}

const isTimeout = (err: unknown) =>
  err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');

function innermostMessage(err: unknown): string | undefined {
  let cur: unknown = err;
  let msg: string | undefined;
  for (let i = 0; i < 5 && cur instanceof Error; i++) {
    msg = cur.message;
    cur = cur.cause;
  }
  return msg;
}

/** The external API's own error message, if its body has one (shortened). */
function upstreamMessage(body: unknown): string | undefined {
  if (body && typeof body === 'object') {
    for (const k of ['message', 'status_verbose', 'error']) {
      const v = (body as Record<string, unknown>)[k];
      if (typeof v === 'string' && v.trim()) return v.trim().slice(0, 200);
    }
  }
  return undefined;
}

function defaultStatusError(api: string, status: number, body: unknown): AppError {
  const detail = upstreamMessage(body);
  const suffix = detail ? `: ${detail}` : '';
  if (status === 401 || status === 403) {
    return new AppError('UPSTREAM_AUTH_FAILED', `${api} rejected the request as unauthorized (HTTP ${status})${suffix}`);
  }
  if (status === 402) return new AppError('UPSTREAM_QUOTA_EXCEEDED', `${api} quota is used up (HTTP 402)${suffix}`);
  if (status === 429) return new AppError('UPSTREAM_RATE_LIMITED', `${api} rate limit reached (HTTP 429), try again later`);
  if (status >= 500) return new AppError('UPSTREAM_UNAVAILABLE', `${api} answered HTTP ${status}${suffix}`);
  return new AppError('UPSTREAM_ERROR', `${api} answered HTTP ${status}${suffix}`);
}

function redactSecrets(err: AppError, secrets: string[]): AppError {
  const usable = secrets.filter((s) => s && s.length >= 4);
  if (!usable.some((s) => err.message.includes(s))) return err;
  let message = err.message;
  for (const s of usable) message = message.split(s).join('[REDACTED]');
  return new AppError(err.code, message, { service: err.service });
}

/**
 * Call an external API with a timeout and validate the JSON answer with zod.
 * Every failure becomes an AppError with a clear code:
 *  - no answer in time      -> UPSTREAM_TIMEOUT
 *  - not reachable          -> UPSTREAM_UNAVAILABLE
 *  - 401/403 -> UPSTREAM_AUTH_FAILED, 402 -> UPSTREAM_QUOTA_EXCEEDED, 429 -> UPSTREAM_RATE_LIMITED,
 *    5xx -> UPSTREAM_UNAVAILABLE, other -> UPSTREAM_ERROR   (overridable with mapStatus)
 *  - not JSON / wrong shape -> UPSTREAM_INVALID_RESPONSE
 * Error messages never contain the request URL's query or the given secrets.
 */
export async function fetchExternal<S extends z.ZodType>(req: ExternalRequest<S>): Promise<ExternalResponse<z.output<S>>> {
  const { api, timeoutMs, secrets = [] } = req;
  try {
    let res: Response;
    let text: string;
    try {
      const hasBody = req.body !== undefined;
      res = await fetch(req.url, {
        method: req.method ?? (hasBody ? 'POST' : 'GET'),
        headers: { accept: 'application/json', ...(hasBody ? { 'content-type': 'application/json' } : {}), ...req.headers },
        ...(hasBody ? { body: JSON.stringify(req.body) } : {}),
        signal: AbortSignal.timeout(timeoutMs),
      });
      text = await res.text();
    } catch (err) {
      if (isTimeout(err)) throw new AppError('UPSTREAM_TIMEOUT', `${api} did not answer within ${timeoutMs} ms`);
      const cause = innermostMessage(err);
      throw new AppError('UPSTREAM_UNAVAILABLE', `${api} is not reachable${cause ? ` (${cause})` : ''}`);
    }

    let body: unknown;
    let isJson = true;
    try {
      body = text ? JSON.parse(text) : undefined;
    } catch {
      isJson = false;
    }

    if (!res.ok) {
      const mapped = req.mapStatus?.(res.status, body);
      if (mapped) throw mapped;
      if (mapped !== null) throw defaultStatusError(api, res.status, body);
    }

    if (!isJson || body === undefined) {
      throw new AppError('UPSTREAM_INVALID_RESPONSE', `${api} answered with a body that is not JSON (HTTP ${res.status})`);
    }
    const parsed = req.schema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(
        'UPSTREAM_INVALID_RESPONSE',
        `${api} answered with unexpected data: ${formatZodIssues(parsed.error).slice(0, 300)}`,
      );
    }
    return { data: parsed.data, status: res.status, headers: res.headers };
  } catch (err) {
    throw err instanceof AppError ? redactSecrets(err, secrets) : err;
  }
}
