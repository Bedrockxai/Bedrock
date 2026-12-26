import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test as base, chromium, type BrowserContext, type CDPSession, type Page, type Worker } from '@playwright/test';
import { ORIGIN } from './server.ts';

interface Reply {
  id?: number;
  result?: { result?: { value?: unknown }; exceptionDetails?: { exception?: { description?: string } } };
}

/** A side panel is not a normal page for Playwright, so the tests talk to it through the browser's own protocol. */
export class SidePanel {
  private next = 1;
  private readonly waiting = new Map<number, (reply: Reply) => void>();
  private readonly root: CDPSession;
  private readonly session: string;

  constructor(root: CDPSession, session: string) {
    this.root = root;
    this.session = session;
    root.on('Target.receivedMessageFromTarget', (event) => {
      if (event.sessionId !== session) return;
      const reply = JSON.parse(event.message) as Reply;
      if (reply.id === undefined) return;
      this.waiting.get(reply.id)?.(reply);
      this.waiting.delete(reply.id);
    });
  }

  async send(method: string, params: Record<string, unknown> = {}) {
    const id = this.next++;
    const reply = new Promise<Reply>((done) => this.waiting.set(id, done));
    await this.root.send('Target.sendMessageToTarget', { sessionId: this.session, message: JSON.stringify({ id, method, params }) });
    return reply;
  }

  /** Runs in the panel. The function is sent as text. */
  async run<T>(fn: (...args: never[]) => T | Promise<T>, ...args: unknown[]): Promise<T> {
    const reply = await this.send('Runtime.evaluate', { expression: `(${fn.toString()})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    const failed = reply.result?.exceptionDetails;
    if (failed) throw new Error(failed.exception?.description ?? 'Failed in the panel');
    return reply.result?.result?.value as T;
  }

  /** Sends a message the way the panel does and returns the answer. */
  async ask<T>(message: object): Promise<T> {
    const answer = await this.run(async (m: object) => {
      const { chrome } = globalThis as unknown as { chrome: { windows: { getCurrent(): Promise<{ id: number }> }; runtime: { sendMessage(m: object): Promise<unknown> } } };
      return chrome.runtime.sendMessage({ windowId: (await chrome.windows.getCurrent()).id, ...m, requestId: crypto.randomUUID() });
    }, message);
    const envelope = answer as { ok: boolean; value?: T; code?: string };
    if (!envelope?.ok) throw new Error(`Refused: ${JSON.stringify(answer)}`);
    return envelope.value as T;
  }

  text(): Promise<string> {
    return this.run(() => document.body.innerText);
  }

  /** Waits for the button with this name, then clicks in the middle of it. */
  async click(name: string) {
    const at = await this.run(async (wanted: string) => {
      const end = Date.now() + 8000;
      let last = '';
      for (;;) {
        const all = [...document.querySelectorAll<HTMLButtonElement>('button')].filter((e) => !e.disabled);
        const hit = all.find((e) => (e.getAttribute('aria-label') ?? e.innerText).trim() === wanted);
        if (hit) {
          hit.scrollIntoView({ block: 'center' });
          const r = hit.getBoundingClientRect();
          // The browser slides the panel open, so the place is only right once it stays the same
          if (last === `${r.x} ${r.y} ${r.width}`) return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
          last = `${r.x} ${r.y} ${r.width}`;
        } else if (Date.now() > end) throw new Error(`No "${wanted}" in: ${all.map((e) => e.getAttribute('aria-label') ?? e.innerText).join(' | ')}`);
        await new Promise((done) => setTimeout(done, 40));
      }
    }, name);
    for (const type of ['mousePressed', 'mouseReleased']) await this.send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
  }

  async until(check: (text: string) => boolean, what: string, timeout = 8000) {
    const end = Date.now() + timeout;
    let last = '';
    while (Date.now() < end) {
      last = await this.text().catch(() => '');
      if (check(last)) return last;
      await new Promise((done) => setTimeout(done, 50));
    }
    throw new Error(`Waited too long for ${what}. The panel shows: ${last.slice(0, 500)}`);
  }
}

export interface Extension {
  context: BrowserContext;
  id: string;
  worker(): Promise<Worker>;
  /** Presses the extension's button in the browser's toolbar while this page is in front. */
  clickToolbarButton(page: Page): Promise<void>;
  /**
   * The browser in the tests has no keyboard shortcuts and no right-click menu of its own, so the event is sent by hand.
   * It then does not count as a click, the side panel refuses, and the extension has to take its small window.
   * `menu` asks about the text right away, `command` (the shortcut) only shows it.
   */
  openSmallWindow(kind?: 'command' | 'menu'): Promise<Page>;
  /** The same, when the panel is open already. `popup`: the shortcut is pressed in the small window itself. */
  sendCommand(kind?: 'command' | 'menu', windowType?: 'normal' | 'popup'): Promise<void>;
  /** An ordinary page with this text in its editor, and no panel open. */
  openSite(path: string, box: string, text: string): Promise<Page>;
  /** Closes the side panel and forgets drafts, settings and recent prompts. */
  forget(): Promise<void>;
  /** Everything the extension has written down, as text. */
  stored(): Promise<string>;
  /** Runs next to our own script in this page, with exactly its rights. */
  asContentScript<T>(page: Page, fn: () => Promise<T>): Promise<T>;
  /** The browser does this by itself after half a minute without work. */
  stopWorker(): Promise<void>;
  /** Loads the extension again while pages are open, as after an update. */
  update(): Promise<void>;
  /** The person removes the extension while pages are open. */
  uninstall(): Promise<void>;
  sidePanel(): Promise<SidePanel>;
  sidePanelOpen(): Promise<boolean>;
  closeSidePanel(): Promise<void>;
}

interface Options {
  scheme?: 'dark' | 'light';
  reducedMotion?: 'reduce';
  args?: string[];
  /** The browser that is installed here, with an empty profile of its own. */
  channel?: 'chrome' | 'msedge';
  /** Pages are as large as their window. Otherwise Playwright holds them at one size. */
  realWindows?: boolean;
}

export async function launch(build = '.output/chrome-mv3-test', options: Options = {}): Promise<Extension & { close(): Promise<void> }> {
  const path = resolve(build);
  const profile = mkdtempSync(join(tmpdir(), 'bedrock-chromium-'));
  const context = await chromium.launchPersistentContext(profile, {
    channel: options.channel ?? 'chromium',
    headless: true,
    colorScheme: options.scheme ?? 'dark',
    ...(options.reducedMotion ? { reducedMotion: options.reducedMotion } : {}),
    ...(options.realWindows ? { viewport: null } : {}),
    // Chrome and Edge do not take an extension from the command line any more, only from a tool that is connected
    args: [...(options.channel ? [] : [`--disable-extensions-except=${path}`, `--load-extension=${path}`]), '--enable-unsafe-extension-debugging', ...(options.realWindows ? ['--screen-info={1920x1080}', '--window-size=1280,900'] : []), ...(options.args ?? [])],
    ...(options.channel ? { ignoreDefaultArgs: ['--disable-extensions'] } : {}),
  });
  const browser = context.browser();
  if (!browser) throw new Error('No browser object');
  const root = await browser.newBrowserCDPSession();
  if (options.channel) await root.send('Extensions.loadUnpacked', { path });
  const worker = async () => context.serviceWorkers()[0] ?? context.waitForEvent('serviceworker');
  const id = new URL((await worker()).url()).host;
  const targets = async () => (await root.send('Target.getTargets', { filter: [{}] })).targetInfos;
  const panelTarget = async () => (await targets()).find((t) => t.type === 'page' && t.url === `chrome-extension://${id}/sidepanel.html`);

  const extension: Extension & { close(): Promise<void> } = {
    context,
    id,
    worker,
    async openSmallWindow(kind = 'menu') {
      const opened = context.waitForEvent('page');
      await extension.sendCommand(kind);
      return opened;
    },
    async sendCommand(kind = 'menu', windowType = 'normal') {
      await (await worker()).evaluate(async ([what, type]) => {
        interface Event { dispatch(...args: unknown[]): void }
        const { chrome } = globalThis as unknown as { chrome: { tabs: { query(q: object): Promise<object[]> }; commands: { onCommand: Event }; contextMenus: { onClicked: Event } } };
        const [tab] = await chrome.tabs.query({ active: true, windowType: type });
        if (what === 'command') chrome.commands.onCommand.dispatch('open-bedrock', tab);
        else chrome.contextMenus.onClicked.dispatch({ menuItemId: 'write-with-bedrock', editable: true, frameId: 0 }, tab);
      }, [kind, windowType] as const);
    },
    async openSite(path, box, text) {
      await extension.closeSidePanel();
      const page = await context.newPage();
      await page.goto(ORIGIN + path);
      await page.getByLabel(box).click();
      await page.keyboard.type(text);
      return page;
    },
    async forget() {
      // While it closes, it saves what it shows
      await extension.closeSidePanel();
      await (await worker()).evaluate(async () => {
        const { chrome } = globalThis as unknown as { chrome: { storage: Record<'local' | 'session', { clear(): Promise<void> }> } };
        await Promise.all([chrome.storage.local.clear(), chrome.storage.session.clear()]);
      });
    },
    async stored() {
      return (await worker()).evaluate(async () => {
        const { chrome } = globalThis as unknown as { chrome: { storage: Record<'local' | 'session', { get(keys: null): Promise<object> }> } };
        return JSON.stringify([await chrome.storage.local.get(null), await chrome.storage.session.get(null)]);
      });
    },
    async asContentScript<T>(page: Page, fn: () => Promise<T>) {
      const session = await context.newCDPSession(page);
      const worlds: { id: number; origin: string }[] = [];
      session.on('Runtime.executionContextCreated', (event) => worlds.push(event.context));
      await session.send('Runtime.enable');
      const ours = worlds.find((world) => world.origin === `chrome-extension://${id}`);
      if (!ours) throw new Error('Our script is not in this page');
      const { result, exceptionDetails } = await session.send('Runtime.evaluate', { contextId: ours.id, expression: `(${fn.toString()})()`, awaitPromise: true, returnByValue: true });
      await session.detach();
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? 'Failed in the page');
      return result.value as T;
    },
    async stopWorker() {
      const target = (await targets()).find((t) => t.type === 'service_worker' && t.url.includes(id));
      if (!target) throw new Error('The worker is not running');
      await root.send('Target.closeTarget', { targetId: target.targetId });
      const end = Date.now() + 3000;
      while ((await targets()).some((t) => t.targetId === target.targetId)) {
        if (Date.now() > end) throw new Error('The worker did not stop');
        await new Promise((done) => setTimeout(done, 30));
      }
    },
    async update() {
      const next = context.waitForEvent('serviceworker');
      await root.send('Extensions.loadUnpacked', { path });
      await next;
    },
    async uninstall() {
      await root.send('Extensions.uninstall', { id });
    },
    async clickToolbarButton(page) {
      const session = await context.newCDPSession(page);
      const { targetInfo } = await session.send('Target.getTargetInfo');
      const tabs = (await root.send('Target.getTargets', { filter: [{ type: 'tab' }] })).targetInfos;
      const tab = tabs.find((t) => t.url === targetInfo.url);
      if (!tab) throw new Error('No tab for this page');
      await root.send('Extensions.triggerAction', { id, targetId: tab.targetId });
    },
    sidePanelOpen: async () => Boolean(await panelTarget()),
    async closeSidePanel() {
      for (let target = await panelTarget(); target; target = await panelTarget()) {
        // It may have closed by itself, together with its window
        await root.send('Target.closeTarget', { targetId: target.targetId }).catch((error: unknown) => {
          if (!String(error).includes('No target with given id')) throw error;
        });
        await new Promise((done) => setTimeout(done, 50));
      }
    },
    async sidePanel() {
      const end = Date.now() + 5000;
      let target = await panelTarget();
      while (!target && Date.now() < end) {
        await new Promise((done) => setTimeout(done, 50));
        target = await panelTarget();
      }
      if (!target) throw new Error('The side panel is not open');
      const { sessionId } = await root.send('Target.attachToTarget', { targetId: target.targetId, flatten: false });
      return new SidePanel(root, sessionId);
    },
    async close() {
      await context.close();
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
  return extension;
}

interface Node {
  nodeName: string;
  backendNodeId: number;
  children?: Node[];
  shadowRoots?: Node[];
}
const find = (node: Node, name: string): Node | undefined => (node.nodeName === name ? node : [...(node.shadowRoots ?? []), ...(node.children ?? [])].map((n) => find(n, name)).find(Boolean));

/** Asks our button in the page. A page cannot look into it, but the browser's own tools can. */
export async function inButton<T>(page: Page, fn: (button: HTMLElement) => T): Promise<T> {
  const session = await page.context().newCDPSession(page);
  try {
    const host = find((await session.send('DOM.getDocument', { depth: -1, pierce: true })).root, 'BEDROCK-BUTTON');
    const button = host && find(host, 'BUTTON');
    if (!button) throw new Error('There is no button in the page');
    const { object } = await session.send('DOM.resolveNode', { backendNodeId: button.backendNodeId });
    const { result } = await session.send('Runtime.callFunctionOn', { objectId: object.objectId!, functionDeclaration: `function () { return (${fn.toString()})(this); }`, returnByValue: true });
    return result.value as T;
  } finally {
    await session.detach();
  }
}

const shownAt = () => {
  const host = document.querySelector<HTMLElement>('bedrock-button');
  const r = host?.getBoundingClientRect();
  return host?.style.visibility === 'visible' && r ? { x: r.x, y: r.y } : null;
};
/** Where the button is, once it is there. */
export async function buttonAt(page: Page): Promise<{ x: number; y: number }> {
  await expect.poll(() => page.evaluate(shownAt), { message: 'the button in the page' }).not.toBeNull();
  return (await page.evaluate(shownAt))!;
}
export const noButton = (page: Page) => expect.poll(() => page.evaluate(shownAt), { message: 'no button in the page' }).toBeNull();
export async function pressButton(page: Page, button: 'left' | 'right' = 'left') {
  const { x, y } = await buttonAt(page);
  await page.mouse.click(x + 16, y + 16, { button });
}

/** One of our test pages at an address that counts as one of the five sites. */
export async function onSite(extension: Extension, path: string, words = ''): Promise<Page> {
  const page = await extension.context.newPage();
  await page.goto(`${ORIGIN}/site/${path}`);
  await buttonAt(page);
  if (words) {
    await page.getByRole('textbox').first().click();
    await page.keyboard.type(words);
  }
  return page;
}

/** One browser for all tests of a file. */
export const test = base.extend<object, { extension: Extension }>({
  extension: [
    // eslint-disable-next-line no-empty-pattern -- Playwright wants the first argument written like this
    async ({}, use) => {
      const extension = await launch();
      await use(extension);
      await extension.close();
    },
    // On a busy machine the browser needs long to start and to close, and both count here
    { scope: 'worker', timeout: 150_000 },
  ],
});
export { expect } from '@playwright/test';
