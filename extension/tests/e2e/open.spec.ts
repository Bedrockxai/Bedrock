import { expect, test } from './chromium.ts';
import { Firefox } from './firefox.ts';

test('Chromium: the toolbar button opens the side panel', async ({ extension }) => {
  const page = await extension.context.newPage();
  await page.goto('http://127.0.0.1:4599/plain');
  expect(await extension.sidePanelOpen()).toBe(false);
  await extension.clickToolbarButton(page);
  const panel = await extension.sidePanel();
  await panel.until((t) => t.includes('Bedrock'), 'the panel');
});

test('Firefox: the toolbar button opens the sidebar', async () => {
  const firefox = await Firefox.start('.output/firefox-mv3-test');
  try {
    await firefox.goto('http://127.0.0.1:4599/plain');
    expect(await firefox.sidebarOpen()).toBe(false);
    await firefox.clickToolbarButton();
    await firefox.until(() => firefox.sidebarOpen(), 'the sidebar');
  } finally {
    await firefox.close();
  }
});
