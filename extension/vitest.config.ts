import { WxtVitest } from 'wxt/testing/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [WxtVitest()],
  define: {
    __API_ORIGIN__: JSON.stringify('https://bedrockxai.com'),
    __SIGN_IN__: 'true',
    __TEST_BUILD__: 'false',
    __CHECK_BUILD__: 'false',
  },
  test: {
    // Not `.test.ts` and `.spec.ts`: the website's own runner looks for those in the whole repository
    include: ['tests/unit/**/*.unit.{ts,tsx}', 'tests/security/**/*.unit.ts'],
    mockReset: true,
    restoreMocks: true,
    coverage: {
      provider: 'v8',
      include: ['src/app/flow.ts', 'src/messaging/**', 'src/sites/**', 'src/api/**', 'src/auth/**', 'src/storage/**'],
      thresholds: { statements: 85, branches: 85, functions: 85, lines: 85 },
      reporter: ['text'],
    },
  },
});
