import { defineConfig } from '@playwright/test';

/** The tests load the test builds: node scripts/build-all.mjs --only-test */
export default defineConfig({
  testDir: 'tests/e2e',
  globalSetup: './tests/e2e/setup.ts',
  workers: 1,
  fullyParallel: false,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  reporter: [['list']],
  outputDir: 'test-results',
  forbidOnly: Boolean(process.env.CI),
});
