import type { Capture } from '../../../src/messaging/protocol.ts';
import { expect, test, type Firefox } from '../firefox.ts';
import { ORIGIN } from '../server.ts';

/** An ordinary page with the cursor in its large box, and the sidebar closed. */
async function prepare(firefox: Firefox, text: string) {
  if (await firefox.sidebarOpen()) await firefox.closeSidebar();
  await firefox.goto(`${ORIGIN}/pages/native.html`);
  const at = await firefox.run(() => {
    const box = document.querySelector('#big')!.getBoundingClientRect();
    return { x: box.x + 20, y: box.y + 12 };
  });
  await firefox.clickAt(at.x, at.y);
  await firefox.type(text);
  expect(await firefox.sidebarOpen()).toBe(false);
  return at;
}

/** What the panel is told when it asks why it was opened. */
async function expectOpenedWith(firefox: Firefox, text: string) {
  await firefox.until(() => firefox.sidebarOpen(), 'the sidebar');
  const page = await firefox.current();
  await firefox.openExtensionPage('/window.html');
  const { capture } = await firefox.ask<{ capture: Capture }>({ type: 'panel/ready' });
  expect(capture.captured?.text).toBe(text);
  await firefox.closeTab();
  await firefox.switchTo(page);
}

test('the toolbar button opens the sidebar with the text of the box', async ({ firefox }) => {
  await prepare(firefox, 'from the toolbar');
  await firefox.clickToolbarButton();
  await expectOpenedWith(firefox, 'from the toolbar');
});

test('Alt+W opens the sidebar with the text of the box', async ({ firefox }) => {
  await prepare(firefox, 'from the keyboard');
  await firefox.altKey('w');
  await expectOpenedWith(firefox, 'from the keyboard');
});

test('the line in the right-click menu opens the sidebar with the text of the box', async ({ firefox }) => {
  const at = await prepare(firefox, 'from the menu');
  await firefox.chooseFromMenu(at.x, at.y);
  await expectOpenedWith(firefox, 'from the menu');
});
