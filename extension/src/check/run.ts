import { browser } from 'wxt/browser';
import { wait } from '../lib/clock';
import { siteOf, type Site } from '../sites/hosts';
import { Finding } from './finding';

export interface OpenPage {
  tabId: number;
  windowId: number;
  site: Site;
}

/** Browsers on a computer do not make their window narrower. Sites show their layout for phones then. */
const NARROW = 500;

export async function openPages(): Promise<OpenPage[]> {
  const tabs = await browser.tabs.query({});
  return tabs.flatMap(({ id, windowId, url }) => {
    const site = siteOf(url ?? '');
    return id === undefined || !site ? [] : [{ tabId: id, windowId, site }];
  });
}

/** Tells when a page was opened, closed or went somewhere else. Returns a function that ends it. */
export function onPages(changed: () => void): () => void {
  const events = [browser.tabs.onCreated, browser.tabs.onRemoved, browser.tabs.onUpdated];
  for (const event of events) event.addListener(changed);
  return () => {
    for (const event of events) event.removeListener(changed);
  };
}

async function look(tabId: number): Promise<Finding> {
  const [frame] = await browser.scripting.executeScript({ target: { tabId }, files: ['/content-scripts/checker.js'] });
  return Finding.parse(frame?.result);
}

/**
 * Checks one page twice: in the window as it is, and in a narrow one. Afterwards the window is as it was. `found` gets
 * each finding at once, so that a problem with the window takes none of them away.
 */
export async function checkOpen({ tabId, windowId }: OpenPage, found: (finding: Finding) => void): Promise<void> {
  await browser.tabs.update(tabId, { active: true });
  const { state = 'normal', left, top, width, height } = await browser.windows.update(windowId, { focused: true });
  found(await look(tabId));
  try {
    await browser.windows.update(windowId, { state: 'normal', width: NARROW });
    await wait(1000);
    found(await look(tabId));
  } finally {
    await browser.windows.update(windowId, state === 'normal' ? { left, top, width, height } : { state });
  }
}

/** Back to the page of the check. */
export async function comeBack(): Promise<void> {
  const tab = await browser.tabs.getCurrent();
  if (tab?.id === undefined) return;
  await browser.tabs.update(tab.id, { active: true });
  await browser.windows.update(tab.windowId, { focused: true });
}

/** For example "Chrome 159". */
export function browserName(agent = navigator.userAgent): string {
  for (const [name, pattern] of [['Edge', /Edg\/(\d+)/], ['Firefox', /Firefox\/(\d+)/], ['Chrome', /Chrome\/(\d+)/]] as const) {
    const version = pattern.exec(agent)?.[1];
    if (version) return `${name} ${version}`;
  }
  return 'another browser';
}
