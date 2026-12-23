import type { z } from 'zod';
import { isErrorResponse, type ErrorCode, type ServiceName } from '@mealmate/contracts';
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

/**
 * Codes that describe a problem with an external API behind a service (bad key, quota, rate
 * limit, ...). They are passed on unchanged, with the service that reported them, so the
 * client sees e.g. "UPSTREAM_QUOTA_EXCEEDED from recipe-service" instead of a generic error.
 */
export const PASS_THROUGH_CODES: readonly ErrorCode[] = [
  'UPSTREAM_TIMEOUT',
  'UPSTREAM_UNAVAILABLE',
  'UPSTREAM_AUTH_FAILED',
  'UPSTREAM_QUOTA_EXCEEDED',
  'UPSTREAM_RATE_LIMITED',
  'UPSTREAM_INVALID_RESPONSE',
];

const isTimeout = (err: unknown) =>
  err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');

/**
 * Call another MealMate service over HTTP with a timeout and validate its answer.
 * All failures become AppErrors that name the failing service:
 *  - no answer in time        -> UPSTREAM_TIMEOUT (504)
 *  - connection failed        -> UPSTREAM_UNAVAILABLE (503)
 *  - external-API error of the service (PASS_THROUGH_CODES) -> same code, same service
 *  - other error status       -> UPSTREAM_ERROR (502), with upstreamCode/upstreamStatus
 *  - answer breaks contract   -> UPSTREAM_INVALID_RESPONSE (502)
 */
export async function callService<S extends z.ZodType>(opts: CallServiceOptions<S>): Promise<z.output<S>> {
  return (await callServiceDetailed(opts)).data;
}

export interface ServiceCallResult<T> {
  data: T;
  /** Response headers, e.g. x-data-source. */
  headers: Headers;
  /** Wall time of the call in ms (rounded). */
  durationMs: number;
}

/** Like callService, but also returns the response headers and the duration. */
export async function callServiceDetailed<S extends z.ZodType>(
  opts: CallServiceOptions<S>,
): Promise<ServiceCallResult<z.output<S>>> {
  const { service, timeoutMs } = opts;
  const started = performance.now();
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
    if (isErrorResponse(payload) && PASS_THROUGH_CODES.includes(payload.error.code)) {
      throw new AppError(payload.error.code, payload.error.message, {
        service: payload.error.service,
        upstreamCode: payload.error.code,
        upstreamStatus: res.status,
      });
    }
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
      'UPSTREAM_INVALID_RESPONSE',
      `${service} sent a response that does not match the contract: ${formatZodIssues(parsed.error)}`,
      { service },
    );
  }
  return { data: parsed.data, headers: res.headers, durationMs: Math.round(performance.now() - started) };
}
