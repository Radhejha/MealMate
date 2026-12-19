import type { z } from 'zod';
import { isErrorResponse, type ServiceName } from '@mealmate/contracts';
import { AppError, formatZodIssues } from './errors.js';
import { REQUEST_ID_HEADER } from './app.js';

export interface CallServiceOptions<S extends z.ZodType> {
  /** The service being called; named in every error. */
  service: ServiceName;
  baseUrl: string;
  path: string;
  method?: 'GET' | 'POST';
  body?: unknown;
  /** Passed on as x-request-id so the request can be followed across services. */
  requestId: string;
  timeoutMs: number;
  /** The response must match this contract. */
  responseSchema: S;
}

const isTimeout = (err: unknown) =>
  err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');

/**
 * Call another MealMate service over HTTP with a timeout and validate its answer.
 * All failures become AppErrors that name the failing service:
 *  - no answer in time        -> UPSTREAM_TIMEOUT (504)
 *  - connection failed        -> UPSTREAM_UNAVAILABLE (503)
 *  - error status / bad body  -> UPSTREAM_ERROR (502), with upstreamCode/upstreamStatus
 */
export async function callService<S extends z.ZodType>(opts: CallServiceOptions<S>): Promise<z.output<S>> {
  const { service, timeoutMs } = opts;
  const method = opts.method ?? (opts.body === undefined ? 'GET' : 'POST');
  const url = new URL(opts.path, opts.baseUrl);
  const headers: Record<string, string> = { accept: 'application/json', [REQUEST_ID_HEADER]: opts.requestId };
  if (opts.body !== undefined) headers['content-type'] = 'application/json';

  let res: Response;
  let payload: unknown;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    try {
      payload = text ? JSON.parse(text) : undefined;
    } catch {
      payload = undefined;
    }
  } catch (err) {
    if (isTimeout(err)) {
      throw new AppError('UPSTREAM_TIMEOUT', `${service} did not answer within ${timeoutMs} ms`, { service, cause: err });
    }
    throw new AppError('UPSTREAM_UNAVAILABLE', `${service} is not reachable at ${url.origin}`, { service, cause: err });
  }

  if (!res.ok) {
    if (isErrorResponse(payload)) {
      throw new AppError(
        'UPSTREAM_ERROR',
        `${service} answered ${res.status} ${payload.error.code}: ${payload.error.message}`,
        { service, upstreamCode: payload.error.code, upstreamStatus: res.status },
      );
    }
    throw new AppError('UPSTREAM_ERROR', `${service} answered HTTP ${res.status}`, {
      service,
      upstreamStatus: res.status,
    });
  }

  const parsed = opts.responseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new AppError(
      'UPSTREAM_ERROR',
      `${service} sent a response that does not match the contract: ${formatZodIssues(parsed.error)}`,
      { service },
    );
  }
  return parsed.data;
}
