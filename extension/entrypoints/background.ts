import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { ApiError } from '../src/api/errors';
import { accessToken, signOut } from '../src/auth/session';
import { cancelSignIn, finishSignIn, startSignIn } from '../src/auth/signIn';
import { captureFrom, remember } from '../src/background/capture';
import { start, whatFor } from '../src/background/start';
import { isOurWindow } from '../src/hosts/window';
import { wait } from '../src/lib/clock';
import type { InsertResult } from '../src/messaging/protocol';
import { listen } from '../src/messaging/receive';
import { MessageError, sendToExtension, sendToTab } from '../src/messaging/send';
import { siteOf } from '../src/sites/hosts';
import { dropDraft } from '../src/storage/drafts';
import { dropTab, linkOf } from '../src/storage/links';
import { migrate } from '../src/storage/migrations';
import { en } from '../src/strings/en';

const MENU = 'write-with-bedrock';
const COMMAND = 'open-bedrock';

/** The page or our script in it is gone: for the panel that is an answer, not a fault. */
const missing = (error: unknown): InsertResult => {
  if (error instanceof MessageError && error.code === 'NOBODY') return { status: 'missing' };
  throw error;
};
const quiet = (error: unknown) => {
  if (!(error instanceof MessageError && error.code === 'NOBODY')) throw error;
};
const report = (error: unknown) => console.error('Bedrock could not start', error);
/** Why there is no token, for the panel to explain. */
const problem = (error: unknown) => {
  if (error instanceof ApiError) return { token: null, problem: error.code };
  throw error;
};

// Every listener is added right away, in the same moment the background starts. A browser that wakes it up for a click
// only delivers the click to listeners that are already there.
export default defineBackground(() => {
  const begin = (trigger: 'toolbar' | 'command' | 'menu', tab: { id?: number; windowId: number; url?: string }, frameId = 0) => {
    const { id: tabId, windowId, url } = tab;
    if (tabId === undefined || isOurWindow(url)) return;
    // The toolbar button on any other page only opens the panel, with the text in it
    const go = trigger !== 'toolbar' || (url !== undefined && siteOf(url) !== null);
    start(trigger, windowId, () => captureFrom({ tabId, windowId, frameId, url }, go)).catch(report);
  };

  browser.action.onClicked.addListener((tab) => begin('toolbar', tab));

  browser.commands?.onCommand.addListener((command, tab) => {
    if (command === COMMAND && tab) begin('command', tab);
  });

  browser.contextMenus?.onClicked.addListener((info, tab) => {
    if (info.menuItemId === MENU && tab) begin('menu', tab, info.frameId ?? 0);
  });

  const addMenu = () => {
    browser.contextMenus?.removeAll().then(() => browser.contextMenus.create({ id: MENU, title: en.menu.write, contexts: ['editable'] })).catch(report);
  };
  browser.runtime.onInstalled.addListener(() => {
    addMenu();
    migrate().catch(report);
  });
  browser.runtime.onStartup.addListener(addMenu);

  browser.tabs.onRemoved.addListener((tabId) => {
    dropTab(tabId)
      .then((fields) => Promise.all(fields.map((fieldId) => sendToExtension({ type: 'bg/fieldLost', fieldId }).catch(quiet))))
      .catch(report);
  });

  // What belongs to a private window goes with it. A moment later, because its panel still writes while it closes
  browser.windows?.onRemoved.addListener((windowId) => {
    wait(1000).then(() => dropDraft('session', windowId)).catch(report);
  });

  // Scripts in pages have no business in the drafts and settings. Not every browser can switch this off
  browser.storage.local.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' }).catch(report);

  listen({
    'content/open': async ({ captured }, sender) => {
      const { id: tabId, windowId, url } = sender.tab ?? {};
      if (tabId === undefined || windowId === undefined) throw new Error('A click without a tab');
      // Called before the first wait: the side panel only opens in the moment of the click
      const opened = start('button', windowId, () => remember({ tabId, windowId, frameId: sender.frameId ?? 0, url }, captured, { go: true, blocked: false }));
      return { opened: await opened };
    },
    'content/fieldLost': async ({ fieldId }, sender) => {
      const link = await linkOf(fieldId);
      // A page can only speak for its own boxes
      if (link && link.tabId === sender.tab?.id) await sendToExtension({ type: 'bg/fieldLost', fieldId }).catch(quiet);
      return {};
    },
    'panel/ready': async ({ windowId }) => ({ capture: windowId === undefined ? null : await whatFor(windowId) }),
    'panel/capture': async ({ windowId }) => {
      const [tab] = await browser.tabs.query({ active: true, ...(windowId === undefined ? { lastFocusedWindow: true } : { windowId }) });
      if (tab?.id === undefined) return { capture: null };
      return { capture: await captureFrom({ tabId: tab.id, windowId: tab.windowId, frameId: 0, url: tab.url }, false) };
    },
    'panel/insert': async ({ fieldId, expectedHash, text, force }) => {
      const link = await linkOf(fieldId);
      if (!link) return { status: 'missing' };
      const result = await sendToTab(link.tabId, link.frameId, { type: 'bg/insert', fieldId, expectedHash, text, force }).catch(missing);
      // The person should see where the text went, also when they looked at another tab meanwhile
      if (result.status === 'inserted') await browser.tabs.update(link.tabId, { active: true });
      return result;
    },
    'panel/undo': async ({ fieldId, force }) => {
      const link = await linkOf(fieldId);
      if (!link) return { status: 'missing' };
      return sendToTab(link.tabId, link.frameId, { type: 'bg/undo', fieldId, force }).catch(missing);
    },
    'panel/getToken': ({ refused }) => accessToken(refused).then((token) => ({ token }), problem),
    'panel/signIn': async () => ({ url: await startSignIn() }),
    'panel/signOut': async () => ({ told: await signOut() }),
    'content/connect': async ({ code, state }) => ({ ok: await finishSignIn(code, state) }),
    'content/cancelled': async ({ state }) => {
      await cancelSignIn(state);
      return {};
    },
  });
});
