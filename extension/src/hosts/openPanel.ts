import { browser } from 'wxt/browser';
import { detectCapabilities, sidebarAction } from './capabilities';
import { closeDrawer, hasStarted, openDrawer } from './drawer';
import { waitForPanel } from './ready';
import { openWindow } from './window';

/** `button` is our button in the page. Firefox does not count a click there as a click on the extension. */
export type Trigger = 'button' | 'toolbar' | 'command' | 'menu';
export type Opened = 'panel' | 'drawer' | 'window';

const complain = (error: unknown) => console.warn('The panel did not open, a window is used instead', error);
const refused = (error: unknown) => {
  complain(error);
  return false;
};

/** Chromium knows the pages of an extension, also while they are loading. */
const sidePanelExists = async (windowId: number) => (await browser.runtime.getContexts({ contextTypes: ['SIDE_PANEL'], windowIds: [windowId] })).length > 0;

/**
 * Opens the best panel this browser has. Call it first in the listener and do not wait for anything before: browsers
 * only open a side panel in the very moment of a click.
 */
export function openPanel(trigger: Trigger, { tabId, windowId }: { tabId: number; windowId: number }): Promise<Opened> {
  if (detectCapabilities().sidePanel) return orWindow(browser.sidePanel.open({ windowId }), windowId, () => sidePanelExists(windowId));
  const sidebar = sidebarAction();
  if (!sidebar || trigger === 'button') return inPage(tabId, windowId);
  const started = sidebar.open();
  // Two panels would show the same draft
  closeDrawer(tabId).catch(complain);
  return orWindow(started, windowId, () => sidebar.isOpen({ windowId }));
}

/** A refusal is known at once. Otherwise the panel's own page has the last word. */
function appears(asked: Promise<boolean>, windowId: number, isThere: () => Promise<boolean>): Promise<boolean> {
  const ready = waitForPanel(windowId, () => isThere().catch(refused));
  return Promise.race([ready, asked.then((yes) => yes && ready)]);
}

async function orWindow(started: Promise<void>, windowId: number, isThere: () => Promise<boolean>): Promise<Opened> {
  if (await appears(started.then(() => true, refused), windowId, isThere)) return 'panel';
  await openWindow(windowId);
  return 'window';
}

/** The drawer, when no sidebar is open already. A site can forbid frames, and then it is the window. */
async function inPage(tabId: number, windowId: number): Promise<Opened> {
  if (await sidebarAction()?.isOpen({ windowId })) return 'panel';
  const drawer = openDrawer(tabId);
  const isThere = async () => {
    const key = await drawer;
    return key !== null && hasStarted(key);
  };
  if (await appears(drawer.then((key) => key !== null), windowId, isThere)) return 'drawer';
  await closeDrawer(tabId);
  await openWindow(windowId);
  return 'window';
}
