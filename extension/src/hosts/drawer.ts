import * as z from 'zod/mini';
import { browser } from 'wxt/browser';
import type { ReplyTo } from '../messaging/protocol';
import type { Sender } from '../messaging/receive';
import { MessageError, sendToTab } from '../messaging/send';
import { uuid } from '../lib/uuid';
import { item } from '../storage/items';

/**
 * The panel inside the page, for browsers that let the button in the page open nothing else. The site could put our page
 * into a frame of its own, so the page only starts with a key that was made for this tab, and each key works once.
 */
const keys = item<Record<string, number>>('session', 'session.drawers', z.record(z.string(), z.int()), () => ({}));

/**
 * Asks our script in the page to show the drawer. Gives the key of the drawer that is open now, once its frame has
 * loaded. Null: there is no script of ours, for example on any other site.
 */
export async function openDrawer(tabId: number): Promise<string | null> {
  const key = uuid();
  await keys.update((all) => ({ ...all, [key]: tabId }));
  const open = await tell(tabId, key);
  // There was one already, so nobody will use the new key
  if (open !== key) await keys.update((all) => without(all, key));
  return open;
}

export async function closeDrawer(tabId: number): Promise<void> {
  await tell(tabId, null);
  // Its page may never have started
  await keys.update((all) => Object.fromEntries(Object.entries(all).filter(([, tab]) => tab !== tabId)));
}

const without = (all: Record<string, number>, key: string) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== key));

/** Whether the page in the drawer runs: then it has used its key. When the site forbids frames, nobody ever does. */
export const hasStarted = async (key: string): Promise<boolean> => !Object.hasOwn(await keys.update((all) => all), key);

/** Whether this key was made for this tab. It is used up by asking. */
async function spendKey(key: string, tabId: number): Promise<boolean> {
  let fits = false;
  await keys.update((all) => {
    fits = all[key] === tabId;
    return Object.fromEntries(Object.entries(all).filter(([k, tab]) => k !== key && (!fits || tab !== tabId)));
  });
  return fits;
}

/** What our page in the frame has to know. In Firefox it cannot ask the browser itself. Null: we have not put it there. */
export async function placeOf(key: string, tab: Sender['tab']): Promise<ReplyTo<'panel/drawer'>['place']> {
  if (tab?.id === undefined || tab.windowId === undefined || !(await spendKey(key, tab.id))) return null;
  const windows = (await browser.windows.getAll()).flatMap((w) => w.id ?? []);
  return { tabId: tab.id, windowId: tab.windowId, isPrivate: tab.incognito ?? false, windows };
}

async function tell(tabId: number, key: string | null): Promise<string | null> {
  try {
    return (await sendToTab(tabId, 0, { type: 'bg/drawer', key })).open;
  } catch (error) {
    if (error instanceof MessageError && error.code === 'NOBODY') return null;
    throw error;
  }
}
