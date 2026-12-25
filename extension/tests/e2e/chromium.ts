import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test as base, chromium, type BrowserContext, type CDPSession, type Page, type Worker } from '@playwright/test';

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

  /** A real click in the middle of the button or link with this name. */
  async click(name: string) {
    await this.until((t) => t.includes(name), name);
    const at = await this.run((wanted: string) => {
      const all = [...document.querySelectorAll<HTMLElement>('button, a, [role="radio"], [role="checkbox"]')];
      const hit = all.find((e) => (e.getAttribute('aria-label') ?? e.innerText).trim() === wanted) ?? all.find((e) => e.innerText.trim().startsWith(wanted));
      if (!hit) throw new Error(`No "${wanted}" in: ${all.map((e) => e.innerText || e.getAttribute('aria-label')).join(' | ')}`);
      hit.scrollIntoView({ block: 'center' });
      const r = hit.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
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
  sidePanel(): Promise<SidePanel>;
  sidePanelOpen(): Promise<boolean>;
  closeSidePanel(): Promise<void>;
}

export async function launch(build = '.output/chrome-mv3-test', options: { scheme?: 'dark' | 'light'; reducedMotion?: 'reduce' } = {}): Promise<Extension & { close(): Promise<void> }> {
  const path = resolve(build);
  const profile = mkdtempSync(join(tmpdir(), 'bedrock-chromium-'));
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    headless: true,
    colorScheme: options.scheme ?? 'dark',
    ...(options.reducedMotion ? { reducedMotion: options.reducedMotion } : {}),
    args: [`--disable-extensions-except=${path}`, `--load-extension=${path}`, '--enable-unsafe-extension-debugging'],
  });
  const browser = context.browser();
  if (!browser) throw new Error('No browser object');
  const root = await browser.newBrowserCDPSession();
  const worker = async () => context.serviceWorkers()[0] ?? context.waitForEvent('serviceworker');
  const id = new URL((await worker()).url()).host;
  const targets = async () => (await root.send('Target.getTargets', { filter: [{}] })).targetInfos;
  const panelTarget = async () => (await targets()).find((t) => t.type === 'page' && t.url === `chrome-extension://${id}/sidepanel.html`);

  return {
    context,
    id,
    worker,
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
        await root.send('Target.closeTarget', { targetId: target.targetId });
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
    { scope: 'worker' },
  ],
});
export { expect } from '@playwright/test';
