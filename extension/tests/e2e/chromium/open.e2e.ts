import { PLANTS } from '../api.ts';
import { expect, test } from '../chromium.ts';
import { ORIGIN } from '../server.ts';

test.beforeEach(({ extension }) => extension.forget());

test('the toolbar button opens the side panel with the text of the box, and asks nothing by itself', async ({ extension }) => {
  const page = await extension.openSite('/pages/native.html', 'Description', PLANTS);
  expect(await extension.sidePanelOpen()).toBe(false);
  await extension.clickToolbarButton(page);
  const panel = await extension.sidePanel();
  await panel.until((t) => t.includes('From 127.0.0.1'), 'where the text is from');
  expect(await panel.run(() => document.querySelector('textarea')?.value)).toBe(PLANTS);
  await page.close();
});

const FIRST = 'Where do you want to use this plant app?';
/** What the server has got from anybody so far. */
const seen = async () => (await fetch(`${ORIGIN}/seen`)).text();

test('menu: when the side panel refuses, a small window opens and asks about the text of the box', async ({ extension }) => {
  const page = await extension.openSite('/pages/native.html', 'Description', PLANTS);
  const panel = await extension.openSmallWindow('menu');
  expect(panel.url()).toContain('/window.html?for=');
  await expect(panel.getByText(PLANTS)).toBeVisible();
  await expect(panel.getByRole('heading', { name: FIRST })).toBeFocused();
  await panel.close();
  await page.close();
});

test('the shortcut: a small window shows the text of the box, and nothing is sent before the person says so', async ({ extension }) => {
  const idea = `${PLANTS} ${Date.now()}`;
  const page = await extension.openSite('/pages/native.html', 'Description', idea);
  const panel = await extension.openSmallWindow('command');
  expect(panel.url()).toContain('/window.html?for=');
  const box = panel.getByRole('textbox', { name: 'What do you want to build?' });
  await expect(box).toHaveValue(idea);
  await expect(box).toBeFocused();
  await page.waitForTimeout(800);
  expect(await seen()).not.toContain(idea);
  await panel.keyboard.press('Enter');
  await expect(panel.getByRole('heading', { name: FIRST })).toBeFocused();
  expect(await seen()).toContain(idea);
  await panel.close();
  await page.close();
});

for (const kind of ['command', 'menu'] as const) {
  test(`${kind}: the person is in no box, so the panel is empty and nothing is sent`, async ({ extension }) => {
    const idea = `half a mail ${Date.now()}`;
    const page = await extension.openSite('/pages/native.html', 'Description', idea);
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    const panel = await extension.openSmallWindow(kind);
    await expect(panel.getByRole('textbox', { name: 'What do you want to build?' })).toHaveValue('');
    await page.waitForTimeout(800);
    expect(await panel.getByRole('textbox', { name: 'What do you want to build?' }).inputValue()).toBe('');
    expect(await seen()).not.toContain(idea);
    await panel.close();
    await page.close();
  });
}

test('menu: a box with a label for a secret is not read', async ({ extension }) => {
  const key = `FAKE-KEY-${Date.now()}`;
  const page = await extension.openSite('/pages/native.html', 'Description', key);
  await page.getByLabel('Description').evaluate((e) => {
    e.removeAttribute('aria-label');
    e.insertAdjacentHTML('beforebegin', '<label for="big">API key</label>');
  });
  const panel = await extension.openSmallWindow('menu');
  await page.waitForTimeout(800);
  await expect(panel.getByRole('textbox', { name: 'What do you want to build?' })).toHaveValue('');
  expect(await seen()).not.toContain(key);
  await panel.close();
  await page.close();
});

test('there is one small window: the shortcut brings it back, and does nothing inside it', async ({ extension }) => {
  const windows = () => extension.context.pages().filter((p) => p.url().includes('/window.html'));
  const page = await extension.openSite('/pages/native.html', 'Description', PLANTS);
  const panel = await extension.openSmallWindow();
  await panel.getByRole('radio', { name: 'On my phone' }).click();
  await extension.sendCommand('command', 'popup');
  await extension.sendCommand('command');
  // The same text again is no new idea
  await expect(panel.getByRole('checkbox', { name: 'Watering' })).toBeVisible();
  await page.waitForTimeout(500);
  expect(windows()).toEqual([panel]);
  await expect(panel.getByRole('dialog')).toHaveCount(0);
  await panel.close();
  await page.close();
});

test('an empty box: the panel opens at the start, with the cursor in it', async ({ extension }) => {
  const page = await extension.openSite('/pages/native.html', 'Description', '');
  const panel = await extension.openSmallWindow('command');
  await expect(panel.getByRole('textbox', { name: 'What do you want to build?' })).toBeFocused();
  await panel.close();
  await page.close();
});

test('a page where extensions cannot work: the panel says so and still writes prompts', async ({ extension }) => {
  await extension.closeSidePanel();
  const page = await extension.context.newPage();
  await page.goto('chrome://version/');
  await extension.clickToolbarButton(page);
  const panel = await extension.sidePanel();
  await panel.until((t) => t.includes('Extensions can’t work on this page. You can still write a prompt here.'), 'the sentence about this page');
  await page.close();
});
