import { defineConfig } from 'vitest/config';

// `npm test` runs every workspace's tests in one vitest run with one summary.
export default defineConfig({
  test: {
    projects: ['packages/*', 'services/*', 'apps/*'],
  },
});
