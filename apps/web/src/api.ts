// The only way the web app talks to the backend: the gateway, under /api (Vite proxy in development,
// nginx in Docker). See ADR 0006.
import {
  isErrorResponse,
  MealPlanResponseSchema,
  ProductResponseSchema,
  ProductSearchResponseSchema,
  type ErrorResponse,
  type MealPlanRequest,
  type MealPlanResponse,
  type Product,
} from '@mealmate/contracts';
import type { z } from 'zod';

export const API_BASE = '/api';

/** A failed call. `body` is the shared ErrorResponse when the gateway sent one. */
export class ApiError extends Error {
  readonly status: number;
  readonly body: ErrorResponse | null;

  constructor(status: number, body: ErrorResponse | null, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

/** Short, readable request id, so a demo request can be found in every service's log. */
export function newRequestId(): string {
  return `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

const UNREACHABLE = 'The MealMate gateway cannot be reached. Is it running (npm run dev)?';

async function call<S extends z.ZodType>(path: string, schema: S, init: RequestInit = {}): Promise<z.output<S>> {
  let res: Response;
  try {
    res = await fetch(API_BASE + path, { ...init, headers: { accept: 'application/json', ...init.headers } });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiError(0, null, UNREACHABLE);
  }
  const text = await res.text();
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    body = undefined;
  }
  if (!res.ok) {
    if (isErrorResponse(body)) throw new ApiError(res.status, body, body.error.message);
    // No ErrorResponse: the proxy answered itself because the gateway is down.
    throw new ApiError(res.status, null, res.status >= 500 ? UNREACHABLE : `The gateway answered HTTP ${res.status}.`);
  }
  // Validate the answer too (same contracts as the services use).
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new ApiError(res.status, null, 'The gateway sent an answer the web app does not understand.');
  return parsed.data;
}

export const api = {
  mealPlan(request: MealPlanRequest, requestId: string): Promise<MealPlanResponse> {
    return call('/meal-plan', MealPlanResponseSchema, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-request-id': requestId },
      body: JSON.stringify(request),
    });
  },
  async searchProducts(q: string, signal?: AbortSignal): Promise<Product[]> {
    const r = await call(`/products/search?q=${encodeURIComponent(q)}`, ProductSearchResponseSchema, signal ? { signal } : {});
    return r.products;
  },
  getProduct(barcode: string): Promise<Product> {
    return call(`/products/${encodeURIComponent(barcode)}`, ProductResponseSchema);
  },
};

/** Friendly text for an error, by error code. The technical message is shown separately. */
export function friendlyMessage(err: ApiError): string {
  const code = err.body?.error.code;
  const service = err.body?.error.service;
  switch (code) {
    case 'UPSTREAM_UNAVAILABLE':
      return `${service ?? 'A service'} is not reachable right now. Please try again in a moment.`;
    case 'UPSTREAM_TIMEOUT':
      return `${service ?? 'A service'} took too long to answer. Please try again.`;
    case 'UPSTREAM_QUOTA_EXCEEDED':
      return 'The daily quota of the recipe database is used up. Try again tomorrow, or start the app in mock mode.';
    case 'UPSTREAM_RATE_LIMITED':
      return 'Too many requests in a short time. Please wait a few seconds and try again.';
    case 'UPSTREAM_AUTH_FAILED':
      return `${service ?? 'A service'} could not log in to its external API (check the API key).`;
    case 'UPSTREAM_INVALID_RESPONSE':
    case 'UPSTREAM_ERROR':
      return `${service ?? 'A service'} sent an unexpected answer. Please try again.`;
    case 'VALIDATION_ERROR':
      return 'Some of your input is not valid. Please check it.';
    case 'PRODUCT_NOT_FOUND':
      return 'No product was found for this barcode.';
    case undefined:
      return err.message;
    default:
      return 'Something went wrong. Please try again.';
  }
}
