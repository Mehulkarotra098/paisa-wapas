import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

// Runs the repo's own API suite (tests/api) against the public link instead of a local server.
export default defineConfig({
  root: fileURLToPath(new URL('../..', import.meta.url)),
  resolve: { alias: [{ find: /^\.\/helpers$/, replacement: fileURLToPath(new URL('./live-helpers.ts', import.meta.url)) }] },
  test: {
    include: ['tests/api/**/*.test.ts'],
    environment: 'node',
    pool: 'forks',
    testTimeout: 120000,
    hookTimeout: 120000,
    env: { PW_TEST_DATABASE_URL: 'live' },
  },
});
