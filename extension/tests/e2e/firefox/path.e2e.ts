import { PLANTS, WRITTEN } from '../api.ts';
import { expect, test, type Firefox } from '../firefox.ts';
import { axe, focused, moving, settled, tooWide } from '../inPage.ts';
import { ORIGIN } from '../server.ts';
import { arrives, FIRST, HOME, tabTo, walk, type Person } from '../walk.ts';

// The person has told the system that there should be less movement
test.use({ prefs: { 'ui.prefersReducedMotion': 1 } });

const text = () => window.report.text();
const sent = () => [window.report.sends, window.report.enters, window.report.submits];

/** Somebody who only has a keyboard, in the real sidebar. */
const person = (firefox: Firefox): Person => ({
  press: (key) => firefox.press(key),
  type: (words) => firefox.press(...words.replaceAll(' ', '\0').split('').map((c) => (c === '\0' ? 'Space' : c))),
  focused: () => firefox.inSidebar(focused),
  text: () => firefox.sidebarText(),
  async check(screen) {
    expect(await firefox.inSidebar(moving), `${screen}: moves`).toEqual([]);
    await firefox.inSidebar(settled);
    expect(await firefox.inSidebar(tooWide), `${screen}: too wide`).toEqual([]);
    expect(await firefox.inSidebar(axe), `${screen}: accessibility`).toEqual([]);
  },
  page: () => firefox.run(text),
});

for (const width of [320, 600]) {
  test(`${width} pixels, only the keyboard, less movement: from the idea to the prompt in the page, and back`, async ({ firefox }) => {
    await firefox.forget();
    await firefox.goto(`${ORIGIN}/pages/prosemirror.html`);
    await firefox.run(() => document.querySelector<HTMLElement>('[aria-label="Message"]')?.focus());
    await firefox.type(PLANTS);
    await firefox.press('Alt+w');
    await firefox.sidebarReady();
    await firefox.sidebarWidth(width);
    const somebody = person(firefox);
    await arrives(somebody, HOME);
    expect(await firefox.inSidebar(() => innerWidth)).toBeGreaterThan(width - 12);
    expect(await firefox.inSidebar(() => innerWidth)).toBeLessThanOrEqual(width);
    // Firefox leaves the keyboard in the page. This is its own key for going to the next part of the window
    expect(await firefox.sidebarHasKeyboard()).toBe(false);
    await firefox.press('Shift+F6');
    await expect.poll(() => firefox.sidebarHasKeyboard()).toBe(true);
    // That key goes to the first button of the sidebar. The shortcut only shows the idea, and asking starts with Enter
    await tabTo(somebody, HOME);
    await somebody.press('Enter');
    await arrives(somebody, FIRST);
    await walk(somebody, '127.0.0.1', PLANTS, WRITTEN);
    expect(await firefox.run(sent)).toEqual([0, 0, 0]);
  });
}
