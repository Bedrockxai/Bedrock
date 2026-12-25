import { browser } from 'wxt/browser';
import type { SiteId } from '../messaging/protocol';
import { MessageError, sendToTab } from '../messaging/send';
import { siteOf } from '../sites/hosts';

/** Open tabs of the five sites. Of all others the browser does not tell us the address. */
async function openSites() {
  const tabs = await browser.tabs.query({});
  return tabs.flatMap(({ id, url }) => {
    const site = siteOf(url ?? '');
    return id === undefined || !site ? [] : [{ tabId: id, site }];
  });
}

/** Tells every open page whether it may show the button. */
export async function showOnSites(hidden: readonly SiteId[]): Promise<void> {
  await Promise.all(
    (await openSites()).map(({ tabId, site }) =>
      sendToTab(tabId, 0, { type: 'bg/button', hidden: !site.button || hidden.includes(site.id) }).catch((error: unknown) => {
        // A tab that has not been used since the browser started
        if (!(error instanceof MessageError && error.code === 'NOBODY')) throw error;
      }),
    ),
  );
}

/**
 * Right after installing or updating. Chromium starts our script only in pages that are opened from now on, and the old
 * script in an open page has lost its extension. The new one takes its place.
 */
export async function startOnSites(): Promise<void> {
  await Promise.all(
    (await openSites()).map(({ tabId }) =>
      browser.scripting.executeScript({ target: { tabId }, files: ['/content-scripts/sites.js'] }).catch((error: unknown) => console.info('This tab gets the button when it is loaded again', error instanceof Error ? error.message : error)),
    ),
  );
}
