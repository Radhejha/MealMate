import { loadConfigOrExit, startService } from '@mealmate/service-kit';
import { buildApp, SERVICE } from './app.js';
import { ConfigSchema } from './config.js';

const config = loadConfigOrExit(SERVICE, ConfigSchema);
await startService(buildApp(config), { host: config.HOST, port: config.RECIPE_SERVICE_PORT });
