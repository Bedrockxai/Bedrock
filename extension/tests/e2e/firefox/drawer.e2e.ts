import { mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PLANTS, WRITTEN } from '../api.ts';
import { expect, test, type Firefox } from '../firefox.ts';
import { onSite } from './onSite.ts';

/**
 * While our page stands in a frame of a site, Firefox gives it only the rights of a script in that site. These are the
 * things that need another way there.
 */
const downloads = resolve('test-results/downloads');
mkdirSync(downloads, { recursive: true });
test.afterAll(() => rmSync(downloads, { recursive: true, force: true }));
test.use({
  prefs: {
    'ui.prefersReducedMotion': 1,
    'browser.download.folderList': 2,
    'browser.download.dir': downloads,
    // Nothing in this test leaves the computer
    'network.dns.localDomains': 'bedrockxai.com,chatgpt.com',
  },
});

const drawers = () => document.querySelectorAll('bedrock-drawer').length;
const stored = (firefox: Firefox) =>
  firefox.run<{ local: string[]; session: string[] }>(async () => {
    const { storage } = (globalThis as unknown as { browser: { storage: Record<'local' | 'session', { get(all: null): Promise<object> }> } }).browser;
    return { local: Object.keys(await storage.local.get(null)), session: Object.keys(await storage.session.get(null)) };
  });

test('nothing may be kept on the device: the answers are still there when the drawer opens again', async ({ firefox }) => {
  await onSite(firefox, 'prosemirror.html', PLANTS);
  const page = await firefox.current();
  await firefox.openExtensionPage('/options.html');
  await firefox.run(async () => {
    const { storage } = (globalThis as unknown as { browser: { storage: { local: { set(values: object): Promise<void> } } } }).browser;
    await storage.local.set({ 'local.settings': { keepDrafts: false } });
  });
  const settings = await firefox.current();
  await firefox.switchTo(page);
  await firefox.pressButton();
  await firefox.drawerShows('1/4');
  await firefox.clickInDrawer('On my phone');
  await firefox.drawerShows('2/4');
  await firefox.clickInDrawer('Close');
  await expect.poll(() => firefox.run(drawers)).toBe(0);

  await firefox.switchTo(settings);
  const { local, session } = await stored(firefox);
  expect(local).not.toContain('local.draft');
  expect(session).toContain('session.draft');
  await firefox.closeTab();
  await firefox.switchTo(page);
  await firefox.pressButton();
  await firefox.drawerShows('2/4');
});

test('copying, saving a file and opening another site work from the drawer', async ({ firefox }) => {
  await onSite(firefox, 'prosemirror.html', `${PLANTS} [clear]`);
  await firefox.pressButton();
  await firefox.drawerShows('Insert into v0');
  await firefox.clickInDrawer('Copy');
  await expect.poll(() => firefox.clipboard()).toBe(WRITTEN);

  await firefox.clickInDrawer('Export');
  await firefox.drawerShows('Download');
  const [name] = /(?<=Download )\S+/.exec(await firefox.drawerText()) ?? [''];
  await firefox.clickInDrawer(`Download ${name}`);
  await expect.poll(() => readdirSync(downloads)).toEqual([name]);
  await expect.poll(() => readFileSync(join(downloads, name), 'utf8')).toContain(WRITTEN.slice(-200));
  await firefox.clickInDrawer('Back');

  const page = await firefox.current();
  await firefox.clickInDrawer('Open in');
  await firefox.clickInDrawer('ChatGPT');
  await expect.poll(() => firefox.tabs()).toContain('https://chatgpt.com/');
  await firefox.switchTo((await firefox.handles()).find((h) => h !== page)!);
  await firefox.closeTab();
  await firefox.switchTo(page);
});
