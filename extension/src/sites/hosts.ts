import type { SiteId } from '../messaging/protocol';

/** The five sites with a button in the page. The manifest and every check of an address come from this list. */
export const SITES = [
  { id: 'chatgpt', name: 'ChatGPT', host: 'chatgpt.com' },
  { id: 'claude', name: 'Claude', host: 'claude.ai' },
  { id: 'lovable', name: 'Lovable', host: 'lovable.dev' },
  { id: 'bolt', name: 'Bolt', host: 'bolt.new' },
  { id: 'v0', name: 'v0', host: 'v0.app' },
] as const satisfies readonly { id: SiteId; name: string; host: string }[];

export type Site = (typeof SITES)[number];

export const SITE_MATCHES = SITES.map((s) => `https://${s.host}/*`);

/** Only in the build for browser tests: local pages with the same kinds of text boxes. */
export const TEST_MATCHES = ['http://127.0.0.1/*', 'http://localhost/*'];

/** The whole host has to be equal. `chatgpt.com.example.org` and `notchatgpt.com` are other sites. */
export function siteOf(address: string): Site | null {
  if (!URL.canParse(address)) return null;
  const url = new URL(address);
  if (url.protocol !== 'https:' || url.port !== '') return null;
  return SITES.find((s) => s.host === url.hostname) ?? null;
}
