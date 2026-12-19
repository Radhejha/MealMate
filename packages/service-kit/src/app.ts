import { randomUUID } from 'node:crypto';
import Fastify, { LogController, type FastifyInstance } from 'fastify';
import { createErrorResponse, type HealthResponse, type ServiceName } from '@mealmate/contracts';
import { toErrorResponse } from './errors.js';

export const REQUEST_ID_HEADER = 'x-request-id';
const VALID_REQUEST_ID = /^[A-Za-z0-9._:-]{1,128}$/;

export interface CreateServiceOptions {
  service: ServiceName;
  version: string;
  logLevel?: string;
}

/**
 * A Fastify instance with everything all MealMate services share:
 * - request id from the x-request-id header (or a new UUID), echoed in the response header
 *   and included as `requestId` in every log line, plus `service` in every log line
 * - GET /health
 * - error and not-found handlers that always answer with the shared ErrorResponse
 */
export function createService({ service, version, logLevel = 'info' }: CreateServiceOptions): FastifyInstance {
  const app = Fastify({
    logger: { level: logLevel, base: { service } },
    requestIdHeader: false,
    logController: new LogController({
      requestIdLogLabel: 'requestId',
      // health checks (e.g. from Docker) would flood the log
      disableRequestLogging: (request) => request.url === '/health',
    }),
    genReqId: (req) => {
      const header = req.headers[REQUEST_ID_HEADER];
      return typeof header === 'string' && VALID_REQUEST_ID.test(header) ? header : randomUUID();
    },
  });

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
    if (status >= 500) request.log.error({ err, code: body.error.code }, body.error.message);
    else request.log.info({ code: body.error.code }, body.error.message);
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
