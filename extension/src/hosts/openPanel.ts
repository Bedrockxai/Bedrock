import { browser } from 'wxt/browser';
import { detectCapabilities, sidebarAction } from './capabilities';
import { waitForPanel } from './ready';
import { openWindow } from './window';

/** `button` is our button in the page. Firefox does not count a click there as a click on the extension. */
export type Trigger = 'button' | 'toolbar' | 'command' | 'menu';
export type Opened = 'panel' | 'window';

/**
 * Opens the best panel this browser has. Call it first in the listener and do not wait for anything before: browsers
 * only open a side panel in the very moment of a click.
 */
export function openPanel(trigger: Trigger, windowId: number): Promise<Opened> {
  const can = detectCapabilities();
  const started = can.sidePanel ? browser.sidePanel.open({ windowId }) : trigger === 'button' ? undefined : sidebarAction()?.open();
  return started ? orWindow(started, windowId) : openWindow(windowId).then(() => 'window');
}

async function orWindow(started: Promise<void>, windowId: number): Promise<Opened> {
  const ready = waitForPanel(windowId);
  const failed = started.then(
    () => false,
    (error: unknown) => {
      console.warn('The panel did not open, a window is used instead', error);
      return true;
    },
  );
  // A refusal is known at once. Otherwise the panel's own page has the last word.
  const opened = await Promise.race([ready, failed.then((f) => (f ? false : ready))]);
  if (opened) return 'panel';
  await openWindow(windowId);
  return 'window';
}
