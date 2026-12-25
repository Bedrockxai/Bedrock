import { browser } from 'wxt/browser';
import { SUPPORT_MAIL, WEB_ORIGIN } from '../config';
import { detectCapabilities } from '../hosts/capabilities';
import { toFront } from '../hosts/window';
import { sendToExtension } from '../messaging/send';
import { clearLocal, deletePrompts, forgetPrompts } from '../storage/clear';
import { recentPrompts, removeRecent } from '../storage/recent';

/** A new tab. The drawer cannot ask Firefox for one, but every page may open one after a click. */
async function openTab(url: string): Promise<void> {
  if (typeof browser.tabs?.create === 'function') await browser.tabs.create({ url });
  else window.open(url, '_blank', 'noopener');
}

/** Everything the screens want from the browser. They never call it themselves, so they can be tested without one. */
export const outside = {
  version: (): string => browser.runtime.getManifest().version,

  /** A page of the Bedrock website, in a new tab. */
  openWeb: (path: '/' | '/privacy' | '/terms' | '/pricing' | '/app/settings') => openTab(WEB_ORIGIN + path),
  openTab,

  /** Opens the page of the website where the person connects the extension to their account. */
  async signIn(): Promise<void> {
    const { url } = await sendToExtension({ type: 'panel/signIn' });
    if (!(await toFront(url))) await openTab(url);
  },
  /** False: the account is gone from this device, but the server could not be told. */
  signOut: async (): Promise<boolean> => (await sendToExtension({ type: 'panel/signOut' })).told,

  /** The person's own mail program. Nothing of the prompt goes into the mail by itself. */
  mail(subject: string) {
    const link = document.createElement('a');
    link.href = `mailto:${SUPPORT_MAIL}?subject=${encodeURIComponent(subject)}`;
    link.click();
  },

  /** False when the browser did not allow it. */
  async copy(text: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (error) {
      console.warn('The clipboard did not take the text', error instanceof Error ? error.name : error);
      return false;
    }
  },

  /** From memory, so nothing has to be allowed for it. */
  download(name: string, mime: string, text: string) {
    const url = URL.createObjectURL(new Blob([text], { type: `${mime};charset=utf-8` }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    // Firefox reads the file a moment after the click
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  },

  /** The keys that open Bedrock. Null: none are set, or this browser has no shortcuts. */
  async shortcut(): Promise<string | null> {
    const all = (await browser.commands?.getAll()) ?? [];
    return all.find((c) => c.name === 'open-bedrock')?.shortcut || null;
  },
  /** The browser's own page for changing them. Every browser has another way there. */
  async changeShortcut(): Promise<void> {
    const open: unknown = Reflect.get(browser.commands ?? {}, 'openShortcutSettings');
    if (typeof open === 'function') await (open as () => Promise<void>)();
    else await openTab('chrome://extensions/shortcuts');
  },

  /** The panel is the browser's sidebar. Firefox leaves the keyboard in the page when it opens one. */
  inSidebar(): boolean {
    const can = detectCapabilities();
    return can.sidebarAction && !can.sidePanel;
  },

  recents: recentPrompts,
  removeRecent,
  forgetPrompts,
  deletePrompts,
  clearLocal,
};
export type Outside = typeof outside;
