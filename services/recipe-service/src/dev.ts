// Development entry point (used by "npm run dev"): readable logs via pino-pretty, then start the server.
// A dynamic import is needed so the variables are set before the config is loaded.
process.env.LOG_PRETTY ??= 'true';
// "npm run dev:mock" passes --mock: example data instead of the external API, no key needed.
// Set (not ??=) so it also wins over a real value in .env.
if (process.argv.includes('--mock')) process.env.RECIPE_SOURCE = 'mock';
await import('./server.js');
