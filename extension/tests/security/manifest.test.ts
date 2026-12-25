import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * What the finished packages ask the person for. A change here is a change of permissions: it needs a line in
 * CHANGELOG.md and docs/PERMISSIONS.md first. Run `node scripts/build-all.mjs` before this test.
 */
const HOSTS = ['https://bedrockxai.com/*', 'https://bolt.new/*', 'https://chatgpt.com/*', 'https://claude.ai/*', 'https://lovable.dev/*', 'https://v0.app/*'];
const BASE = ['activeTab', 'contextMenus', 'scripting', 'storage'];
const SAVED = {
  chrome: { permissions: [...BASE, 'sidePanel'].sort(), hosts: HOSTS },
  edge: { permissions: [...BASE, 'sidePanel'].sort(), hosts: HOSTS },
  firefox: { permissions: BASE, hosts: HOSTS },
  safari: { permissions: BASE, hosts: HOSTS },
} as const;

interface Manifest {
  manifest_version: number;
  version: string;
  permissions?: string[];
  optional_permissions?: string[];
  optional_host_permissions?: string[];
  host_permissions?: string[];
  externally_connectable?: unknown;
  side_panel?: unknown;
  sidebar_action?: unknown;
  minimum_chrome_version?: string;
  content_security_policy: { extension_pages: string };
  content_scripts: { matches: string[]; all_frames?: boolean; world?: string }[];
  web_accessible_resources?: { resources: string[]; matches: string[] }[];
  browser_specific_settings?: { gecko: { id: string; data_collection_permissions: object } };
}

describe.each(Object.entries(SAVED))('%s package', (browser, saved) => {
  const path = `.output/${browser}-mv3/manifest.json`;
  const read = (): Manifest => {
    if (!existsSync(path)) throw new Error('Build first: node scripts/build-all.mjs');
    return JSON.parse(readFileSync(path, 'utf8')) as Manifest;
  };

  it('asks for exactly the saved permissions', () => {
    const manifest = read();
    expect(manifest.manifest_version).toBe(3);
    expect([...(manifest.permissions ?? [])].sort()).toEqual(saved.permissions);
    expect([...(manifest.host_permissions ?? [])].sort()).toEqual(saved.hosts);
    expect(manifest.optional_permissions).toBeUndefined();
    expect(manifest.optional_host_permissions).toBeUndefined();
  });

  it('runs in the page only on the five sites and in the main frame', () => {
    const scripts = read().content_scripts;
    expect(scripts).toHaveLength(1);
    expect([...(scripts[0]?.matches ?? [])].sort()).toEqual(HOSTS.filter((h) => !h.includes('bedrockxai')));
    expect(scripts[0]?.all_frames).toBeUndefined();
    expect(scripts[0]?.world).toBeUndefined();
  });

  it('has no script for signing in, because the website has no page for it yet', () => {
    expect(readdirSync(`.output/${browser}-mv3/content-scripts`).filter((f) => f.endsWith('.js')).sort()).toEqual(['generic.js', 'sites.js']);
  });

  it('cannot be reached from web pages and runs only its own code', () => {
    const manifest = read();
    expect(manifest.externally_connectable).toBeUndefined();
    const rules = Object.fromEntries(manifest.content_security_policy.extension_pages.split('; ').map((r) => [r.split(' ')[0], r.split(' ').slice(1)]));
    expect(rules['script-src']).toEqual(["'self'"]);
    expect(rules['style-src']).toEqual(["'self'"]);
    expect(rules['connect-src']).toEqual(['https://bedrockxai.com']);
    expect(rules['object-src']).toEqual(["'none'"]);
  });

  it('lets the five sites reach one page, and only where the drawer is needed', () => {
    const open = read().web_accessible_resources;
    if (browser === 'chrome' || browser === 'edge') return expect(open).toBeUndefined();
    expect(open).toHaveLength(1);
    expect(open?.[0]?.resources).toEqual(['drawer.html']);
    expect([...(open?.[0]?.matches ?? [])].sort()).toEqual(HOSTS.filter((h) => !h.includes('bedrockxai')));
  });

  it('does not carry the page that tries real sites', () => {
    expect(readdirSync(`.output/${browser}-mv3`).filter((f) => f.endsWith('.html') && f.startsWith('check'))).toEqual([]);
  });

  it('tells Firefox what leaves the browser: the text of the chosen box, and nothing else while there are no accounts', () => {
    const gecko = read().browser_specific_settings?.gecko;
    if (browser !== 'firefox') return expect(gecko).toBeUndefined();
    expect(gecko).toMatchObject({ id: 'extension@bedrockxai.com', data_collection_permissions: { required: ['websiteContent'] } });
    expect(gecko?.data_collection_permissions).not.toHaveProperty('optional');
  });

  it('has only the panel its browser knows', () => {
    const manifest = read();
    expect(Boolean(manifest.side_panel)).toBe(browser === 'chrome' || browser === 'edge');
    expect(Boolean(manifest.sidebar_action)).toBe(browser === 'firefox');
    expect(manifest.minimum_chrome_version).toBe(browser === 'chrome' || browser === 'edge' ? '116' : undefined);
  });
});
