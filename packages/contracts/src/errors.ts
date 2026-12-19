// The one shared JSON error format of all MealMate services.
import { z } from 'zod';
import { ServiceNameSchema, type ServiceName } from './services.js';

export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'NOT_FOUND',
  'PRODUCT_NOT_FOUND',
  'UPSTREAM_TIMEOUT',
  'UPSTREAM_UNAVAILABLE',
  'UPSTREAM_ERROR',
  'UPSTREAM_AUTH_FAILED',
  'UPSTREAM_QUOTA_EXCEEDED',
  'UPSTREAM_RATE_LIMITED',
  'UPSTREAM_INVALID_RESPONSE',
  'CONFIG_ERROR',
  'INTERNAL_ERROR',
] as const;
export const ErrorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const ErrorResponseSchema = z.object({
  error: z.object({
    code: ErrorCodeSchema,
    message: z.string().min(1),
    /** The service where the error happened (for upstream errors: the failing service). */
    service: ServiceNameSchema,
    requestId: z.string().min(1),
  }),
});
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;

/** HTTP status that goes with each error code. */
export const HTTP_STATUS_BY_CODE: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 400,
  NOT_FOUND: 404,
  /** The external API does not know this product (e.g. unknown barcode). */
  PRODUCT_NOT_FOUND: 404,
  /** A service, or the external API behind it, did not answer in time. */
  UPSTREAM_TIMEOUT: 504,
  /** A service, or the external API behind it, could not be reached or answered 5xx. */
  UPSTREAM_UNAVAILABLE: 503,
  /** A service answered with an error that has no more specific code. */
  UPSTREAM_ERROR: 502,
  /** The external API rejected our API key (401/403). A configuration problem on our side. */
  UPSTREAM_AUTH_FAILED: 502,
  /** The external API's daily quota is used up (Spoonacular 402). */
  UPSTREAM_QUOTA_EXCEEDED: 503,
  /** The external API (or our own protection of it) says: too many requests, try again later. */
  UPSTREAM_RATE_LIMITED: 429,
  /** The external API answered with invalid JSON or with data that does not match the expected schema. */
  UPSTREAM_INVALID_RESPONSE: 502,
  CONFIG_ERROR: 500,
  INTERNAL_ERROR: 500,
};

export interface ErrorInput {
  code: ErrorCode;
  message: string;
  service: ServiceName;
  requestId: string;
}

/** Build a valid ErrorResponse body. */
export function createErrorResponse(input: ErrorInput): ErrorResponse {
  return ErrorResponseSchema.parse({ error: input });
}

/** True if a value (e.g. a parsed response body from another service) is an ErrorResponse. */
export function isErrorResponse(value: unknown): value is ErrorResponse {
  return ErrorResponseSchema.safeParse(value).success;
}
