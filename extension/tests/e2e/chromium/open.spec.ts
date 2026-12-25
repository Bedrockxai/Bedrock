import { PLANTS } from '../api.ts';
import { expect, test } from '../chromium.ts';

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

for (const kind of ['command', 'menu'] as const) {
  test(`${kind}: when the side panel refuses, a small window opens and asks about the text of the box`, async ({ extension }) => {
    const page = await extension.openSite('/pages/native.html', 'Description', PLANTS);
    const panel = await extension.openSmallWindow(kind);
    expect(panel.url()).toContain('/window.html?for=');
    await expect(panel.getByText(PLANTS)).toBeVisible();
    await expect(panel.getByRole('heading', { name: 'Where do you want to use this plant app?' })).toBeFocused();
    await panel.close();
    await page.close();
  });
}

test('there is one small window: the shortcut brings it back, and does nothing inside it', async ({ extension }) => {
  const windows = () => extension.context.pages().filter((p) => p.url().includes('/window.html'));
  const page = await extension.openSite('/pages/native.html', 'Description', PLANTS);
  const panel = await extension.openSmallWindow();
  await panel.getByRole('radio', { name: 'On my phone' }).click();
  await extension.sendCommand('command', 'popup');
  await extension.sendCommand();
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
  const panel = await extension.openSmallWindow();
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
