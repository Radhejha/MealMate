// Development entry point (used by "npm run dev"): readable logs via pino-pretty, then start the server.
// A dynamic import is needed so the variable is set before the config is loaded.
process.env.LOG_PRETTY ??= 'true';
await import('./server.js');
