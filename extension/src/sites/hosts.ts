/** The five sites with a button in the page. The manifest is built from this list. */
export const SITE_MATCHES = [
  'https://chatgpt.com/*',
  'https://claude.ai/*',
  'https://lovable.dev/*',
  'https://bolt.new/*',
  'https://v0.app/*',
] as const;

/** Only in the build for browser tests: local pages with the same kinds of text boxes. */
export const TEST_MATCHES = ['http://127.0.0.1/*', 'http://localhost/*'] as const;
