import { defineConfig } from 'wxt';
import { SITE_MATCHES, TEST_MATCHES } from './src/sites/hosts';

const API = 'https://bedrockxai.com';
/** Browser tests talk to a server on this machine (tests/e2e/mock-api.ts). */
const TEST_API = 'http://127.0.0.1:4599';

/** A local server may be used while developing, never any other address. */
function apiOrigin(mode: string): string {
  if (mode === 'test') return TEST_API;
  const wanted = process.env.WXT_API_ORIGIN;
  if (mode !== 'development' || !wanted) return API;
  const url = new URL(wanted);
  if (url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') throw new Error('WXT_API_ORIGIN must be on this machine');
  return url.origin;
}

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  // Imports are written out, so a reader sees where each name comes from
  imports: false,
  manifestVersion: 3,
  outDirTemplate: '{{browser}}-mv{{manifestVersion}}{{modeSuffix}}',
  vite: ({ mode }) => ({
    define: {
      __API_ORIGIN__: JSON.stringify(apiOrigin(mode)),
      __SIGN_IN__: JSON.stringify(mode === 'test' || process.env.WXT_SIGN_IN === 'on'),
      __TEST_BUILD__: JSON.stringify(mode === 'test'),
    },
    // Source maps never go into a package (docs/SECURITY_REVIEW.md)
    build: { sourcemap: false },
  }),
  manifest: ({ browser, mode }) => {
    const chromium = browser !== 'firefox' && browser !== 'safari';
    const test = mode === 'test';
    const api = apiOrigin(mode);
    return {
      name: 'Bedrock: Build Prompts for AI Tools',
      short_name: 'Bedrock',
      description: 'Type one rough idea in ChatGPT, Claude, Lovable, Bolt or v0. Bedrock asks a few questions and writes the full build prompt.',
      homepage_url: 'https://bedrockxai.com',
      permissions: ['storage', 'activeTab', 'scripting', 'contextMenus', ...(chromium ? ['sidePanel'] : [])],
      host_permissions: ['https://bedrockxai.com/*', ...SITE_MATCHES, ...(test ? TEST_MATCHES : [])],
      action: { default_title: 'Open Bedrock' },
      commands: {
        'open-bedrock': {
          // In Firefox on Windows and Linux Alt+B opens the Bookmarks menu, also with Shift, and never gets here
          suggested_key: { default: browser === 'firefox' ? 'Alt+W' : 'Alt+B' },
          description: 'Open Bedrock with the text in the current box',
        },
      },
      content_security_policy: {
        extension_pages: [
          "default-src 'self'",
          "script-src 'self'",
          "style-src 'self'",
          "img-src 'self' data:",
          "font-src 'self'",
          `connect-src ${api}`,
          "object-src 'none'",
          "base-uri 'none'",
          "form-action 'none'",
        ].join('; '),
      },
      ...(chromium ? { minimum_chrome_version: '116' } : {}),
      ...(browser === 'firefox'
        ? {
            browser_specific_settings: {
              gecko: {
                id: 'extension@bedrockxai.com',
                strict_min_version: '140.0',
                // Has to match what the code sends (docs/PRIVACY.md)
                data_collection_permissions: {
                  required: ['websiteContent', 'authenticationInfo'],
                  optional: ['technicalAndInteraction'],
                },
              },
            },
          }
        : {}),
    };
  },
});
