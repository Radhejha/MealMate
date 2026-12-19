import { z } from 'zod';
import {
  createErrorResponse,
  HTTP_STATUS_BY_CODE,
  type ErrorCode,
  type ErrorResponse,
  type ServiceName,
} from '@mealmate/contracts';

export interface AppErrorOptions {
  /** Service where the error happened. Defaults to the service handling the request. */
  service?: ServiceName;
  /** For errors from a downstream service: the error code it returned. */
  upstreamCode?: ErrorCode;
  /** For errors from a downstream service: the HTTP status it returned. */
  upstreamStatus?: number;
  cause?: unknown;
}

/** An error that is turned into the shared ErrorResponse by the error handler. */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly service: ServiceName | undefined;
  readonly upstreamCode: ErrorCode | undefined;
  readonly upstreamStatus: number | undefined;

  constructor(code: ErrorCode, message: string, options: AppErrorOptions = {}) {
    super(message, { cause: options.cause });
    this.name = 'AppError';
    this.code = code;
    this.service = options.service;
    this.upstreamCode = options.upstreamCode;
    this.upstreamStatus = options.upstreamStatus;
  }

  get statusCode(): number {
    return HTTP_STATUS_BY_CODE[this.code];
  }
}

/** "goal.targetKcal: Too small; fridgeItems: Required" */
export function formatZodIssues(error: z.ZodError): string {
  return error.issues.map((i) => `${i.path.length ? i.path.join('.') : '(root)'}: ${i.message}`).join('; ');
}

function isZodError(err: unknown): err is z.ZodError {
  return err instanceof z.ZodError || (err instanceof Error && err.name === 'ZodError' && 'issues' in err);
}

/** Validate request input. Throws a VALIDATION_ERROR (400) with readable messages. */
export function parseInput<S extends z.ZodType>(schema: S, data: unknown, where = 'request'): z.output<S> {
  const r = schema.safeParse(data);
  if (!r.success) throw new AppError('VALIDATION_ERROR', `Invalid ${where}: ${formatZodIssues(r.error)}`);
  return r.data;
}

/** Validate a response before sending it. A mismatch is our bug, so it is an INTERNAL_ERROR (500). */
export function parseOutput<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const r = schema.safeParse(data);
  if (!r.success) {
    throw new AppError('INTERNAL_ERROR', `Response does not match the contract: ${formatZodIssues(r.error)}`);
  }
  return r.data;
}

/** Map any thrown value to an HTTP status and the shared ErrorResponse body. */
export function toErrorResponse(
  err: unknown,
  service: ServiceName,
  requestId: string,
): { status: number; body: ErrorResponse } {
  let code: ErrorCode = 'INTERNAL_ERROR';
  let message = 'Internal server error';
  let errorService: ServiceName = service;

  if (err instanceof AppError) {
    code = err.code;
    message = err.message;
    errorService = err.service ?? service;
  } else if (isZodError(err)) {
    code = 'VALIDATION_ERROR';
    message = `Invalid request: ${formatZodIssues(err)}`;
  } else if (err instanceof Error && typeof (err as Error & { statusCode?: unknown }).statusCode === 'number') {
    // Fastify's own errors (invalid JSON, unsupported media type, body too large, ...)
    const status = (err as Error & { statusCode: number }).statusCode;
    if (status === 404) {
      code = 'NOT_FOUND';
      message = err.message;
    } else if (status >= 400 && status < 500) {
      code = 'VALIDATION_ERROR';
      message = err.message;
    }
  }

  const body = createErrorResponse({ code, message: message || code, service: errorService, requestId });
  return { status: HTTP_STATUS_BY_CODE[code], body };
}
