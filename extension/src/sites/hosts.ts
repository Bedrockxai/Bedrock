import type { SiteId } from '../messaging/protocol';

export interface Site {
  id: SiteId;
  name: string;
  host: string;
  /** Off: no button in the page, for a site where it does not work well. The shortcut, the menu and the toolbar stay. */
  button: boolean;
}

/** The five sites with a button in the page. The manifest and every check of an address come from this list. */
export const SITES: readonly Site[] = [
  { id: 'chatgpt', name: 'ChatGPT', host: 'chatgpt.com', button: true },
  { id: 'claude', name: 'Claude', host: 'claude.ai', button: true },
  { id: 'lovable', name: 'Lovable', host: 'lovable.dev', button: true },
  { id: 'bolt', name: 'Bolt', host: 'bolt.new', button: true },
  { id: 'v0', name: 'v0', host: 'v0.app', button: true },
];

export const SITE_MATCHES = SITES.map((s) => `https://${s.host}/*`);

/** Only in the build for browser tests: local pages with the same kinds of text boxes. */
export const TEST_MATCHES = ['http://127.0.0.1/*', 'http://localhost/*'];
/** Also only there: local pages that count as one of the five sites. */
export const TEST_SITE_MATCH = 'http://127.0.0.1/site/*';

/** Not from src/config.ts, because wxt.config.ts reads this file too, before there is a build. */
declare const __TEST_BUILD__: boolean | undefined;
const isTestSite = (url: URL): boolean => typeof __TEST_BUILD__ !== 'undefined' && __TEST_BUILD__ === true && url.hostname === '127.0.0.1' && url.pathname.startsWith('/site/');

/** The whole host has to be equal. `chatgpt.com.example.org` and `notchatgpt.com` are other sites. */
export function siteOf(address: string): Site | null {
  if (!URL.canParse(address)) return null;
  const url = new URL(address);
  if (isTestSite(url)) return SITES.find((s) => s.id === 'v0') ?? null;
  if (url.protocol !== 'https:' || url.port !== '') return null;
  return SITES.find((s) => s.host === url.hostname) ?? null;
}
