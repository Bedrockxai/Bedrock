import type { Page } from '@playwright/test';
import { PLANTS, WRITTEN } from '../api.ts';
import { expect, test } from '../chromium.ts';
import { axe, focused, moving, settled, tooWide } from '../inPage.ts';
import { arrives, FIRST, HOME, walk, type Person } from '../walk.ts';

test.beforeEach(({ extension }) => extension.forget());

const text = () => window.report.text();
const sent = () => [window.report.sends, window.report.enters, window.report.submits];

/** Somebody who only has a keyboard. */
const person = (panel: Page, page: Page): Person => ({
  press: (key) => panel.keyboard.press(key),
  type: (words) => panel.keyboard.type(words),
  focused: () => panel.evaluate(focused),
  text: () => panel.evaluate(() => document.body.innerText),
  async check(screen) {
    expect(await panel.evaluate(moving), `${screen}: moves`).toEqual([]);
    await panel.evaluate(settled);
    expect(await panel.evaluate(tooWide), `${screen}: too wide`).toEqual([]);
    expect(await panel.evaluate(axe), `${screen}: accessibility`).toEqual([]);
  },
  page: () => page.evaluate(text),
});

for (const width of [320, 600]) {
  test(`${width} pixels, only the keyboard, less movement: from the idea to the prompt in the page, and back`, async ({ extension }) => {
    const page = await extension.openSite('/pages/prosemirror.html', 'Message', PLANTS);
    const panel = await extension.openSmallWindow('command');
    await panel.setViewportSize({ width, height: 560 });
    await panel.emulateMedia({ reducedMotion: 'reduce' });
    const somebody = person(panel, page);
    // The shortcut only shows the idea. Asking starts with Enter
    await arrives(somebody, HOME);
    await somebody.press('Enter');
    await arrives(somebody, FIRST);
    await walk(somebody, '127.0.0.1', PLANTS, WRITTEN);
    expect(await page.evaluate(sent)).toEqual([0, 0, 0]);
    await panel.close();
    await page.close();
  });
}

test('the side panel, only the mouse', async ({ extension }) => {
  const page = await extension.openSite('/pages/react.html', 'Message', PLANTS);
  await extension.clickToolbarButton(page);
  const panel = await extension.sidePanel();
  // The toolbar button only opens the panel. Whether questions are asked is up to the person
  await panel.until((t) => t.includes('From 127.0.0.1'), 'where the text is from');
  await panel.click('Ask the questions');
  await panel.click('On my phone');
  await panel.click('Watering');
  await panel.click('Sunlight');
  await panel.click('Next question');
  await panel.click('Not sure, choose for me');
  await panel.until((t) => t.includes('Is there anything it must never do?'), 'the last question');
  await panel.click('Skip');
  const review = await panel.until((t) => t.includes('Ready when you are'), 'the review');
  expect(review).toMatch(/On my phone[^]*Watering, Sunlight[^]*Not sure, choose for me[^]*Skipped/);
  await panel.click('Write my prompt');
  await panel.click('Insert into 127.0.0.1');
  await panel.until((t) => t.includes('Inserted.'), 'the word that it is in the page');
  expect(await page.evaluate(text)).toBe(WRITTEN);
  await panel.click('Undo');
  await panel.until((t) => t.includes('Your text is back'), 'the word that the text is back');
  expect(await page.evaluate(text)).toBe(PLANTS);
  expect(await page.evaluate(sent)).toEqual([0, 0, 0]);
  await page.close();
});
