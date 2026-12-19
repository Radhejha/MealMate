import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';
import type { ServiceName } from '@mealmate/contracts';

/** Settings every service has. Each service adds its own PORT variable. */
export const baseConfigShape = {
  HOST: z.string().min(1).default('127.0.0.1'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /** Human-readable logs via pino-pretty (development only; set by the services' src/dev.ts). */
  LOG_PRETTY: z.stringbool().default(false),
};

/** Settings for services that call an external API. */
export const externalApiConfigShape = {
  /** How long successful external API answers are cached (0 = no cache). Default 10 minutes. */
  CACHE_TTL_SECONDS: z.coerce.number().int().min(0).max(86_400).default(600),
};

/** Timeout in milliseconds with a default, e.g. timeoutMs(6000). */
export const timeoutMs = (defaultMs: number) => z.coerce.number().int().min(100).max(120_000).default(defaultMs);

/** Port variable with a default, e.g. port(4001). */
export const port = (defaultPort: number) => z.coerce.number().int().min(1).max(65535).default(defaultPort);

export class ConfigError extends Error {
  constructor(service: ServiceName, issues: string[]) {
    super(
      `[${service}] Invalid configuration:\n` +
        issues.map((i) => `  - ${i}`).join('\n') +
        '\nCheck your environment variables or the .env file in the repository root (template: .env.example).',
    );
    this.name = 'ConfigError';
  }
}

/** Find the repository root's .env (walks up from this file; works for src/ and dist/). */
function findRootEnv(): string | undefined {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(dir, 'package.json')) && fs.existsSync(path.join(dir, 'tsconfig.base.json'))) {
      const file = path.join(dir, '.env');
      return fs.existsSync(file) ? file : undefined;
    }
    dir = path.dirname(dir);
  }
  return undefined;
}

let dotenvLoaded = false;

/**
 * Load the root .env (variables already set in the environment win) and validate the
 * configuration with zod. Empty values (e.g. `GEMINI_MODEL=`) count as "not set".
 * Throws a ConfigError listing every problem.
 */
export function loadConfig<S extends z.ZodType>(
  service: ServiceName,
  schema: S,
  env: NodeJS.ProcessEnv = process.env,
): z.output<S> {
  if (env === process.env && !dotenvLoaded) {
    const file = findRootEnv();
    if (file) loadDotenv({ path: file, quiet: true });
    dotenvLoaded = true;
  }
  const cleaned = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined && v.trim() !== ''));
  const r = schema.safeParse(cleaned);
  if (!r.success) {
    throw new ConfigError(
      service,
      r.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
    );
  }
  return r.data;
}

/** Like loadConfig, but prints the problems and exits the process (for server entry points). */
export function loadConfigOrExit<S extends z.ZodType>(service: ServiceName, schema: S): z.output<S> {
  try {
    return loadConfig(service, schema);
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  }
}

/** Read "version" from the package.json one folder above the calling file (src/ or dist/). */
export function readPackageVersion(importMetaUrl: string): string {
  try {
    const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', importMetaUrl), 'utf8')) as { version?: string };
    return pkg.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}
