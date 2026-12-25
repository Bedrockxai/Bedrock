import { browser } from 'wxt/browser';

const PAGE = '/window.html';

/** Our own small window. Whoever presses the shortcut in it is with Bedrock already. */
export const isOurWindow = (url: string | undefined): boolean => url !== undefined && url.startsWith(browser.runtime.getURL(PAGE));

/** Windows that are being opened right now, so that pressing the shortcut twice does not open two. */
const opening = new Map<number, Promise<void>>();

/**
 * The last way to show the panel, and it works everywhere: a small window, or a tab where windows do not exist.
 * There is one for each browser window. When it is open already, it comes to the front.
 */
export function openWindow(windowId: number): Promise<void> {
  const work = opening.get(windowId) ?? show(browser.runtime.getURL(`${PAGE}?for=${windowId}`)).finally(() => opening.delete(windowId));
  opening.set(windowId, work);
  return work;
}

async function show(url: string): Promise<void> {
  if (await toFront(url)) return;
  if (typeof browser.windows?.create === 'function') await browser.windows.create({ url, type: 'popup', width: 440, height: 760 });
  else await browser.tabs.create({ url });
}

/** Shows the tab with exactly this address. False when there is none, or when this page may not look (the drawer in Firefox). */
export async function toFront(url: string): Promise<boolean> {
  // The browser only tells us the addresses of pages we have access to: our own and those of Bedrock and the five sites
  const open = ((await browser.tabs?.query({})) ?? []).find((tab) => tab.url === url || tab.pendingUrl === url);
  if (open?.id === undefined) return false;
  await browser.tabs.update(open.id, { active: true });
  await browser.windows?.update(open.windowId, { focused: true });
  return true;
}
