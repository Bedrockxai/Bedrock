import { PLANTS, WRITTEN } from '../api.ts';
import { expect, extensionPage, test } from '../firefox.ts';
import { axe, focused, moving, over, settled, tooWide } from '../inPage.ts';
import { ORIGIN } from '../server.ts';
import { arrives, FIRST, walk, type Person } from '../walk.ts';
import { onSite } from './onSite.ts';

// The person has told the system that there should be less movement
test.use({ prefs: { 'ui.prefersReducedMotion': 1 } });

const QUESTION = 'Where do you want to use this plant app?';
const text = () => window.report.text();
const sent = () => [window.report.sends, window.report.enters, window.report.submits];
const drawers = () => document.querySelectorAll('bedrock-drawer').length;
const label = () => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName;

test('the recorded pages: the button stands in the site’s row and covers nothing of the site', async ({ firefox }) => {
  for (const name of ['bolt/wide', 'bolt/narrow', 'v0/wide', 'v0/narrow']) {
    await firefox.goto(`${ORIGIN}/site/${name}`);
    const at = await firefox.buttonAt();
    expect(await firefox.run(over, 'bedrock-button'), name).toEqual([]);
    const card = await firefox.run(() => {
      const { x, y, right, bottom } = document.querySelector('[data-card]')!.getBoundingClientRect();
      return { x, y, right, bottom };
    });
    expect(at.x > card.x && at.x + 32 < card.right && at.y > card.y && at.y + 32 < card.bottom, name).toBe(true);
  }
});

test('one press opens the drawer. From there to the prompt in the box and back, only with the keyboard', async ({ firefox }) => {
  await onSite(firefox, 'prosemirror.html', PLANTS);
  await firefox.pressButton();
  await firefox.drawerShows(QUESTION);
  expect(await firefox.sidebarOpen()).toBe(false);
  await expect.poll(() => firefox.keyboardIn()).toContain('/drawer.html');
  const somebody: Person = {
    press: (key) => firefox.press(key),
    type: (words) => firefox.press(...words.replaceAll(' ', '\0').split('').map((c) => (c === '\0' ? 'Space' : c))),
    focused: () => firefox.inDrawer(focused),
    text: () => firefox.drawerText(),
    async check(screen) {
      expect(await firefox.inDrawer(moving), `${screen}: moves`).toEqual([]);
      await firefox.inDrawer(settled);
      expect(await firefox.inDrawer(tooWide), `${screen}: too wide`).toEqual([]);
      expect(await firefox.inDrawer(axe), `${screen}: accessibility`).toEqual([]);
    },
    page: () => firefox.run(text),
  };
  await arrives(somebody, FIRST);
  // In it, Escape closes a sheet and leaves the drawer open
  await walk(somebody, 'v0', PLANTS, WRITTEN);
  expect(await firefox.run(drawers)).toBe(1);
  await firefox.press('Escape');
  await expect.poll(() => firefox.run(drawers)).toBe(0);
  expect(await firefox.run(label)).toBe('Message');
  await firefox.type('!');
  expect((await firefox.run(text)).length).toBe(PLANTS.length + 1);
  expect(await firefox.run(sent)).toEqual([0, 0, 0]);
});

test('the drawer shows nothing private, and its close button gives the cursor back', async ({ firefox }) => {
  await onSite(firefox, 'prosemirror.html');
  await firefox.pressButton();
  await firefox.drawerShows('Coding Agent');
  await firefox.clickInDrawer('Menu');
  await firefox.drawerShows('New prompt');
  const menu = await firefox.drawerText();
  for (const word of ['Recent prompts', 'Settings', 'Sign in', 'Sign out']) expect(menu).not.toContain(word);
  await firefox.press('Escape');
  await firefox.until(async () => !(await firefox.drawerText()).includes('New prompt'), 'the end of the menu');
  expect(await firefox.run(drawers)).toBe(1);
  await firefox.clickInDrawer('Close');
  await expect.poll(() => firefox.run(drawers)).toBe(0);
  expect(await firefox.run(label)).toBe('Message');
});

test('who has gone back to typing keeps the keyboard, also when the questions arrive', async ({ firefox }) => {
  const at = await onSite(firefox, 'prosemirror.html', `${PLANTS} [slow]`);
  await firefox.pressButton();
  await firefox.until(async () => (await firefox.drawerText()) !== '', 'the drawer');
  await firefox.clickAt(at.x, at.y);
  await firefox.type('ab');
  await firefox.drawerShows(QUESTION);
  await firefox.type('cd');
  expect(await firefox.run(text)).toContain('abcd');
  expect(await firefox.run(label)).toBe('Message');
});

test('a site cannot open our page itself: without the key it stays empty and does nothing', async ({ firefox }) => {
  await onSite(firefox, 'prosemirror.html', PLANTS);
  for (const key of ['', '#', '#3f0c7a52-9f0e-4a86-9d0c-0a4c3d8b7e11']) {
    await firefox.run((url: string) => {
      document.querySelector('iframe')?.remove();
      const frame = document.createElement('iframe');
      frame.src = url;
      document.body.append(frame);
    }, extensionPage('/drawer.html') + key);
    await firefox.until(() => firefox.inDrawer(() => document.readyState === 'complete'), 'our page in the frame');
    await new Promise((done) => setTimeout(done, 700));
    expect(await firefox.drawerText(), key).toBe('');
  }
});

test('a site learns nothing from the drawer: not its address, which is different for every person, and not its key', async ({ firefox }) => {
  await onSite(firefox, 'prosemirror.html', PLANTS);
  await firefox.run(() => {
    const told: string[] = [];
    Object.assign(window, { told });
    window.addEventListener('message', (event) => told.push(`message from ${event.origin}`));
    new PerformanceObserver((list) => told.push(...list.getEntries().map((e) => e.name))).observe({ entryTypes: ['resource', 'navigation'] });
  });
  await firefox.pressButton();
  await firefox.drawerShows(QUESTION);
  const { told, frames, outside } = await firefox.run(() => ({
    told: (window as unknown as { told: string[] }).told.concat(performance.getEntries().map((e) => e.name)),
    frames: window.length,
    outside: document.querySelector('bedrock-drawer')!.outerHTML + String(document.querySelector('bedrock-drawer')!.shadowRoot) + String(document.activeElement?.tagName),
  }));
  expect(told.filter((name) => /extension:|message/.test(name))).toEqual([]);
  expect(frames).toBe(0);
  expect(outside).not.toMatch(/extension:|drawer\.html/);
  expect(outside).toContain('nullBEDROCK-DRAWER');
});

test('the sidebar and the drawer are not open at the same time', async ({ firefox }) => {
  await onSite(firefox, 'prosemirror.html', PLANTS);
  await firefox.pressButton();
  await firefox.drawerShows(QUESTION);
  await firefox.clickToolbarButton();
  await firefox.sidebarReady();
  await expect.poll(() => firefox.run(drawers)).toBe(0);
  // And the button then uses the sidebar that is open
  await firefox.pressButton();
  await firefox.until(async () => (await firefox.sidebarText()).includes(QUESTION), 'the first question in the sidebar');
  expect(await firefox.run(drawers)).toBe(0);
});

for (const [what, page] of [['allows no frames, styles and requests of others', 'strict'], ['shuts out every frame that has not agreed to it', 'apart']] as const) {
  test(`a site that ${what}: button and drawer work all the same`, async ({ firefox }) => {
    await onSite(firefox, `v0/wide?${page}`, PLANTS);
    expect(await firefox.run(() => window.crossOriginIsolated)).toBe(page === 'apart');
    await firefox.pressButton();
    await firefox.drawerShows(QUESTION);
    // The drawer has its own look as well, not only its text
    const { x, right, height } = await firefox.run(() => document.querySelector('bedrock-drawer')!.getBoundingClientRect().toJSON() as DOMRect);
    expect([right - x, height > 400]).toEqual([400, true]);
    await firefox.press('Escape');
    await expect.poll(() => firefox.run(drawers)).toBe(0);
  });
}
