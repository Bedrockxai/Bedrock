import { defineConfig } from '@playwright/test';

/**
 * The tests load the test builds: node scripts/build-all.mjs --only-test
 * At most two test workers, because this also runs on small machines. Each has a browser of its own.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  globalSetup: './tests/e2e/setup.ts',
  workers: 2,
  fullyParallel: false,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  reporter: [['list']],
  outputDir: 'test-results',
  forbidOnly: Boolean(process.env.CI),
  projects: [
    { name: 'chromium', testDir: 'tests/e2e/chromium' },
    { name: 'firefox', testDir: 'tests/e2e/firefox', workers: 1 },
  ],
});
