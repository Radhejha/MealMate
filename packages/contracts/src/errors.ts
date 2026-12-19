// The one shared JSON error format of all MealMate services.
import { z } from 'zod';
import { ServiceNameSchema, type ServiceName } from './services.js';

export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'NOT_FOUND',
  'UPSTREAM_TIMEOUT',
  'UPSTREAM_UNAVAILABLE',
  'UPSTREAM_ERROR',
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
  UPSTREAM_TIMEOUT: 504,
  UPSTREAM_UNAVAILABLE: 503,
  UPSTREAM_ERROR: 502,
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
