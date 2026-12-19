import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import Fastify, { LogController, type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { createErrorResponse, type HealthResponse, type ServiceName } from '@mealmate/contracts';
import { AppError, toErrorResponse } from './errors.js';

export const REQUEST_ID_HEADER = 'x-request-id';
const VALID_REQUEST_ID = /^[A-Za-z0-9._:-]{1,128}$/;

export interface CreateServiceOptions {
  service: ServiceName;
  version: string;
  logLevel?: string;
  /** Pretty-print logs with pino-pretty (development only). Falls back to JSON if it is not installed. */
  pretty?: boolean;
}

/** Like Fastify's default, but with the response time rounded to 0.1 ms. */
class ServiceLogController extends LogController {
  override requestCompleted(error: Error | null, request: FastifyRequest, reply: FastifyReply): void {
    if (this.isLogDisabled(request)) return;
    const responseTime = Math.round(reply.elapsedTime * 10) / 10;
    if (error) reply.log.error({ res: reply, err: error, responseTime }, 'request errored');
    else reply.log.info({ res: reply, responseTime }, 'request completed');
  }
}

/** Innermost cause message, e.g. "connect ECONNREFUSED 127.0.0.1:4002". */
function rootCause(err: unknown): string | undefined {
  let cause = err instanceof Error ? err.cause : undefined;
  let message: string | undefined;
  for (let i = 0; i < 5 && cause instanceof Error; i++) {
    message = cause.message;
    cause = cause.cause;
  }
  return message;
}

/** pino-pretty is a devDependency: it is missing in production installs and Docker images. */
function prettyAvailable(): boolean {
  try {
    createRequire(import.meta.url).resolve('pino-pretty');
    return true;
  } catch {
    return false;
  }
}

/** One readable line per log entry, with the request id in front of the message. */
const PRETTY_TRANSPORT = {
  target: 'pino-pretty',
  options: {
    colorize: true,
    translateTime: 'HH:MM:ss.l',
    singleLine: true,
    ignore: 'pid,hostname,service,requestId,req,res,responseTime',
    messageFormat:
      '{if requestId}[{requestId}] {end}{msg}{if req.method} {req.method} {req.url}{end}{if res.statusCode} -> {res.statusCode} ({responseTime} ms){end}',
  },
};

/**
 * A Fastify instance with everything all MealMate services share:
 * - request id from the x-request-id header (or a new UUID), echoed in the response header
 *   and included as `requestId` in every log line, plus `service` in every log line
 * - GET /health
 * - error and not-found handlers that always answer with the shared ErrorResponse
 */
export function createService({ service, version, logLevel = 'info', pretty = false }: CreateServiceOptions): FastifyInstance {
  const usePretty = pretty && prettyAvailable();
  const app = Fastify({
    logger: { level: logLevel, base: { service }, ...(usePretty ? { transport: PRETTY_TRANSPORT } : {}) },
    requestIdHeader: false,
    logController: new ServiceLogController({
      requestIdLogLabel: 'requestId',
      // health checks (e.g. from Docker) would flood the log
      disableRequestLogging: (request) => request.url === '/health',
    }),
    genReqId: (req) => {
      const header = req.headers[REQUEST_ID_HEADER];
      return typeof header === 'string' && VALID_REQUEST_ID.test(header) ? header : randomUUID();
    },
  });

  if (pretty && !usePretty) app.log.warn('LOG_PRETTY is set but pino-pretty is not installed; logging JSON');

  app.addHook('onRequest', async (request, reply) => {
    reply.header(REQUEST_ID_HEADER, request.id);
  });

  app.get('/health', async (): Promise<HealthResponse> => ({
    status: 'ok',
    service,
    version,
    time: new Date().toISOString(),
  }));

  app.setErrorHandler((err, request, reply) => {
    const { status, body } = toErrorResponse(err, service, request.id);
    const { code, service: failing } = body.error;
    if (err instanceof AppError) {
      // Expected errors (validation, not found, downstream down): one line, no stack trace.
      const fields = { code, ...(failing !== service ? { failingService: failing } : {}), cause: rootCause(err) };
      if (status >= 500) request.log.warn(fields, body.error.message);
      else request.log.info(fields, body.error.message);
    } else if (status >= 500) {
      // Unexpected errors: full error with stack trace.
      request.log.error({ err, code }, body.error.message);
    } else {
      request.log.info({ code }, body.error.message);
    }
    return reply.status(status).send(body);
  });

  app.setNotFoundHandler((request, reply) =>
    reply.status(404).send(
      createErrorResponse({
        code: 'NOT_FOUND',
        message: `Route ${request.method} ${request.url.split('?')[0]} not found`,
        service,
        requestId: request.id,
      }),
    ),
  );

  return app;
}

/** Listen on host:port and close cleanly on SIGINT/SIGTERM. */
export async function startService(app: FastifyInstance, opts: { host: string; port: number }): Promise<void> {
  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'shutting down');
    try {
      await app.close();
    } finally {
      process.exit(0);
    }
  };
  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  try {
    await app.listen({ host: opts.host, port: opts.port });
  } catch (err) {
    app.log.fatal({ err }, `could not listen on ${opts.host}:${opts.port}`);
    process.exit(1);
  }
}
