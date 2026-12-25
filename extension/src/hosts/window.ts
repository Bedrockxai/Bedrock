import { browser } from 'wxt/browser';

/** The last way to show the panel, and it works everywhere: a small window, or a tab where windows do not exist. */
export async function openWindow(windowId: number): Promise<void> {
  const url = browser.runtime.getURL(`/window.html?for=${windowId}`);
  if (typeof browser.windows?.create !== 'function') {
    await browser.tabs.create({ url });
    return;
  }
  await browser.windows.create({ url, type: 'popup', width: 440, height: 760 });
}
