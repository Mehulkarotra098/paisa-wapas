import { defineConfig } from '@playwright/test';
import { chromiumPath } from './scripts/pw-browser.mjs';

const port = Number(process.env.PW_E2E_PORT ?? 4174);

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  // every test makes its own presenter session and scene runs, so tests are isolated and can run side by side
  fullyParallel: true,
  workers: Number(process.env.PW_WORKERS ?? 4),
  retries: 0,
  reporter: [['list']],
  outputDir: 'test-results',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: 'retain-on-failure',
    launchOptions: { executablePath: chromiumPath() },
  },
  projects: [
    { name: 'phone', use: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } },
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
  ],
  webServer: {
    command: 'node scripts/reset-db.mjs && node --disable-warning=ExperimentalWarning dist/server/index.mjs',
    url: `http://127.0.0.1:${port}/api/health`,
    reuseExistingServer: false,
    timeout: 30_000,
    env: { PORT: String(port), PW_DB_PATH: 'data/e2e.demo.db', PW_PROVIDER_LATENCY_MS: '300' },
  },
});
