import type { Capture } from '../../../src/messaging/protocol.ts';
import { expect, test, type Extension } from '../chromium.ts';
import { ORIGIN } from '../server.ts';

/** An ordinary page with the cursor in its large box, and no panel open. */
async function prepare(extension: Extension, text: string) {
  await extension.closeSidePanel();
  const page = await extension.context.newPage();
  await page.goto(`${ORIGIN}/pages/native.html`);
  await page.getByLabel('Description').click();
  await page.keyboard.type(text);
  return page;
}

/**
 * The browser in the tests has no keyboard shortcuts and no right-click menu of its own, so the event is sent by hand.
 * It then does not count as a click, the side panel refuses, and the extension has to take its small window.
 */
async function send(extension: Extension, kind: 'command' | 'menu') {
  const opened = extension.context.waitForEvent('page');
  await (await extension.worker()).evaluate(async (what) => {
    interface Event { dispatch(...args: unknown[]): void }
    const { chrome } = globalThis as unknown as { chrome: { tabs: { query(q: object): Promise<object[]> }; commands: { onCommand: Event }; contextMenus: { onClicked: Event } } };
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (what === 'command') chrome.commands.onCommand.dispatch('open-bedrock', tab);
    else chrome.contextMenus.onClicked.dispatch({ menuItemId: 'write-with-bedrock', editable: true, frameId: 0 }, tab);
  }, kind);
  return opened;
}

test('the toolbar button opens the side panel with the text of the box', async ({ extension }) => {
  const page = await prepare(extension, 'from the toolbar');
  expect(await extension.sidePanelOpen()).toBe(false);
  await extension.clickToolbarButton(page);
  const panel = await extension.sidePanel();
  const { capture } = await panel.ask<{ capture: Capture }>({ type: 'panel/ready' });
  expect(capture.captured?.text).toBe('from the toolbar');
  await page.close();
});

for (const kind of ['command', 'menu'] as const) {
  test(`${kind}: when the side panel refuses, a small window opens with the text of the box`, async ({ extension }) => {
    const page = await prepare(extension, `from the ${kind}`);
    const small = await send(extension, kind);
    expect(small.url()).toContain('/window.html?for=');
    const capture = await small.evaluate(async () => {
      const { chrome } = globalThis as unknown as { chrome: { runtime: { sendMessage(m: object): Promise<{ value: { capture: Capture } }> } } };
      const windowId = Number(new URLSearchParams(location.search).get('for'));
      return (await chrome.runtime.sendMessage({ type: 'panel/ready', windowId, requestId: crypto.randomUUID() })).value.capture;
    });
    expect(capture.captured?.text).toBe(`from the ${kind}`);
    await small.close();
    await page.close();
  });
}

test('a page where extensions cannot work opens the panel and says so', async ({ extension }) => {
  const page = await extension.context.newPage();
  await page.goto('chrome://version/');
  await extension.clickToolbarButton(page);
  const panel = await extension.sidePanel();
  const { capture } = await panel.ask<{ capture: Capture }>({ type: 'panel/ready' });
  expect(capture).toMatchObject({ captured: null, blocked: true });
  await page.close();
});
