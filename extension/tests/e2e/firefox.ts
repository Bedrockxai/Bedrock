import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { connect, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test as base } from '@playwright/test';

/**
 * Drives a real Firefox through Marionette, the protocol built into it. Playwright cannot load extensions in Firefox, and
 * the newer protocol does not open extension pages. Only used by tests.
 */
export const FIREFOX_UUID = '11111111-2222-4333-8444-555555555555';
export const FIREFOX_ID = 'extension@bedrockxai.com';
const PORT = 2929;

/** From FIREFOX_PATH, or from .browsers (npx @puppeteer/browsers install firefox@stable --path .browsers). */
export function firefoxPath(): string | null {
  const given = process.env.FIREFOX_PATH;
  if (given) return existsSync(given) ? given : null;
  const root = resolve('.browsers/firefox');
  if (!existsSync(root)) return null;
  for (const build of readdirSync(root)) {
    for (const file of ['core/firefox.exe', 'firefox/firefox', 'Firefox.app/Contents/MacOS/firefox']) {
      const path = join(root, build, file);
      if (existsSync(path)) return path;
    }
  }
  return null;
}

type Reply = [type: number, id: number, error: { error: string; message: string } | null, result: unknown];

export class Firefox {
  private next = 1;
  private readonly waiting = new Map<number, { done: (value: unknown) => void; fail: (error: Error) => void }>();
  private buffer = Buffer.alloc(0);

  private readonly child: ChildProcess;
  private readonly socket: Socket;
  private readonly profile: string;

  private constructor(child: ChildProcess, socket: Socket, profile: string) {
    this.child = child;
    this.socket = socket;
    this.profile = profile;
    socket.on('data', (chunk: Buffer) => this.read(chunk));
  }

  static async start(extension: string, options: { headless?: boolean; prefs?: Record<string, string | number | boolean> } = {}): Promise<Firefox> {
    const path = firefoxPath();
    if (!path) throw new Error('No Firefox. Set FIREFOX_PATH.');
    const profile = mkdtempSync(join(tmpdir(), 'bedrock-firefox-'));
    const prefs = {
      'marionette.port': PORT,
      'extensions.webextensions.uuids': JSON.stringify({ [FIREFOX_ID]: FIREFOX_UUID }),
      'browser.shell.checkDefaultBrowser': false,
      'browser.startup.homepage_override.mstone': 'ignore',
      'browser.aboutwelcome.enabled': false,
      'datareporting.policy.dataSubmissionEnabled': false,
      'app.update.disabledForTesting': true,
      'toolkit.cosmeticAnimations.enabled': false,
      ...options.prefs,
    };
    writeFileSync(join(profile, 'user.js'), Object.entries(prefs).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});\n`).join(''));
    const child = spawn(path, ['--marionette', '--no-remote', '--profile', profile, ...(options.headless === false ? [] : ['--headless'])], {
      stdio: 'ignore',
      // Lets the tests press the toolbar button and look at the sidebar
      env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' },
    });
    const socket = await this.reach();
    const firefox = new Firefox(child, socket, profile);
    await new Promise((done) => setTimeout(done, 50));
    await firefox.send('WebDriver:NewSession', { capabilities: { alwaysMatch: { acceptInsecureCerts: true } } });
    await firefox.send('Addon:Install', { path: resolve(extension), temporary: true });
    return firefox;
  }

  private static async reach(): Promise<Socket> {
    const end = Date.now() + 25_000;
    while (Date.now() < end) {
      const socket = await new Promise<Socket | null>((done) => {
        const s = connect(PORT, '127.0.0.1');
        s.once('connect', () => done(s));
        s.once('error', () => done(null));
      });
      if (socket) return socket;
      await new Promise((done) => setTimeout(done, 200));
    }
    throw new Error('Firefox did not answer');
  }

  /** Messages look like `12:[1,3,null,{}]`: the number of bytes, then JSON. The first one is a greeting. */
  private read(chunk: Buffer) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    for (;;) {
      const colon = this.buffer.indexOf(58);
      if (colon < 0) return;
      const size = Number(this.buffer.subarray(0, colon).toString());
      if (this.buffer.length < colon + 1 + size) return;
      const message: unknown = JSON.parse(this.buffer.subarray(colon + 1, colon + 1 + size).toString('utf8'));
      this.buffer = this.buffer.subarray(colon + 1 + size);
      if (!Array.isArray(message)) continue;
      const [, id, error, result] = message as Reply;
      const job = this.waiting.get(id);
      this.waiting.delete(id);
      if (error) job?.fail(new Error(`${error.error}: ${error.message}`));
      else job?.done(result);
    }
  }

  send(command: string, params: Record<string, unknown> = {}): Promise<unknown> {
    const id = this.next++;
    const body = Buffer.from(JSON.stringify([0, id, command, params]), 'utf8');
    return new Promise((done, fail) => {
      this.waiting.set(id, { done, fail });
      this.socket.write(Buffer.concat([Buffer.from(`${body.length}:`), body]));
    });
  }

  private async value(command: string, params: Record<string, unknown> = {}): Promise<unknown> {
    const result = await this.send(command, params);
    return typeof result === 'object' && result !== null && 'value' in result ? result.value : result;
  }

  async goto(url: string) {
    await this.send('WebDriver:Navigate', { url });
  }

  current(): Promise<string> {
    return this.value('WebDriver:GetWindowHandle') as Promise<string>;
  }

  async switchTo(handle: string) {
    await this.send('WebDriver:SwitchToWindow', { handle, focus: true });
  }

  /** Closes the tab the test is in. Afterwards a test has to say where to go on. */
  async closeTab() {
    await this.send('WebDriver:CloseWindow');
  }

  /** Opens one of the extension's own pages in a new tab. The normal way of going there is not allowed for tests. */
  async openExtensionPage(path: string) {
    const before = await this.handles();
    await this.chrome((url: string) => {
      const w = window as unknown as { gBrowser: { addTrustedTab(url: string): unknown; selectedTab: unknown } };
      w.gBrowser.selectedTab = w.gBrowser.addTrustedTab(url);
    }, extensionPage(path));
    await this.until(async () => (await this.handles()).length > before.length);
    const handle = (await this.handles()).find((h) => !before.includes(h));
    if (!handle) throw new Error('The page did not open');
    await this.switchTo(handle);
    await this.until(() => this.run(() => document.readyState === 'complete' && location.protocol === 'moz-extension:'));
  }

  async handles(): Promise<string[]> {
    return (await this.send('WebDriver:GetWindowHandles')) as string[];
  }

  async until(check: () => Promise<boolean>, what = 'something', timeout = 8000) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      if (await check().catch(() => false)) return;
      await new Promise((done) => setTimeout(done, 80));
    }
    throw new Error(`Waited too long for ${what}`);
  }

  /** Runs in the page. The function is sent as text, so it cannot use anything from outside. */
  async run<T>(fn: (...args: never[]) => T | Promise<T>, ...args: unknown[]): Promise<T> {
    const script = `const [args, done] = [Array.from(arguments).slice(0, -1), arguments[arguments.length - 1]];
      Promise.resolve().then(() => (${fn.toString()})(...args)).then((v) => done({ v }), (e) => done({ e: String(e) }));`;
    const out = (await this.value('WebDriver:ExecuteAsyncScript', { script, args, scriptTimeout: 30_000, newSandbox: true })) as { v: T; e?: string };
    if (out.e !== undefined) throw new Error(out.e);
    return out.v;
  }

  /** Sends a message the way the panel does and returns the answer. The test has to be in one of the extension's pages. */
  async ask<T>(message: object): Promise<T> {
    const answer = await this.run(async (json: string) => {
      const { browser } = globalThis as unknown as { browser: { windows: { getCurrent(): Promise<{ id: number }> }; runtime: { sendMessage(m: object): Promise<unknown> } } };
      const windowId = (await browser.windows.getCurrent()).id;
      return JSON.stringify(await browser.runtime.sendMessage({ windowId, ...(JSON.parse(json) as object), requestId: crypto.randomUUID() }));
    }, JSON.stringify(message));
    const envelope = JSON.parse(answer) as { ok: boolean; value?: T };
    if (!envelope?.ok) throw new Error(`Refused: ${answer}`);
    return envelope.value as T;
  }

  /** Runs in the browser itself: toolbar, sidebar, tabs. */
  async chrome<T>(fn: (...args: never[]) => T | Promise<T>, ...args: unknown[]): Promise<T> {
    await this.send('Marionette:SetContext', { value: 'chrome' });
    try {
      return await this.run(fn, ...args);
    } finally {
      await this.send('Marionette:SetContext', { value: 'content' });
    }
  }

  /** Presses the extension's button in the toolbar. New buttons start inside the extensions menu, so it is moved out first. */
  async clickToolbarButton() {
    await this.chrome(async () => {
      const w = window as unknown as { CustomizableUI: { addWidgetToArea(id: string, area: string): void; getWidget(id: string): { forWindow(win: unknown): { node: Element } } } };
      const id = 'extension_bedrockxai_com-browser-action';
      w.CustomizableUI.addWidgetToArea(id, 'nav-bar');
      const { node } = w.CustomizableUI.getWidget(id).forWindow(window);
      (node.querySelector<HTMLElement>('.unified-extensions-item-action-button') ?? (node as HTMLElement)).click();
    });
  }

  sidebarOpen(): Promise<boolean> {
    return this.chrome(() => {
      const w = window as unknown as { SidebarController: { isOpen: boolean; currentID: string } };
      return w.SidebarController.isOpen && w.SidebarController.currentID.includes('bedrockxai');
    });
  }

  closeSidebar(): Promise<void> {
    return this.chrome(() => (window as unknown as { SidebarController: { hide(): void } }).SidebarController.hide());
  }

  /** Alt and a letter, pressed in the browser and not only in the page, so that menus and shortcuts get it. */
  altKey(letter: string): Promise<void> {
    return this.chrome((key: string) => {
      interface Processor {
        beginInputTransactionForTests(win: Window): boolean;
        keydown(event: KeyboardEvent): number;
        keyup(event: KeyboardEvent): void;
      }
      const { classes, interfaces } = (globalThis as unknown as { Components: { classes: Record<string, { createInstance(type: unknown): Processor }>; interfaces: Record<string, unknown> } }).Components;
      const keys = classes['@mozilla.org/text-input-processor;1']!.createInstance(interfaces.nsITextInputProcessor);
      keys.beginInputTransactionForTests(window);
      const alt = new window.KeyboardEvent('', { key: 'Alt', code: 'AltLeft', keyCode: 18 });
      const other = new window.KeyboardEvent('', { key, code: `Key${key.toUpperCase()}`, keyCode: key.toUpperCase().charCodeAt(0) });
      keys.keydown(alt);
      keys.keydown(other);
      keys.keyup(other);
      keys.keyup(alt);
    }, letter);
  }

  /** Opens the menu of the right mouse button at this place and chooses our line in it. */
  async chooseFromMenu(x: number, y: number) {
    await this.clickAt(x, y, 2);
    const ours = 'extension_bedrockxai_com-menuitem-_write-with-bedrock';
    await this.until(() => this.chrome((id: string) => (document.getElementById('contentAreaContextMenu') as unknown as { state: string }).state === 'open' && document.getElementById(id) !== null, ours), 'the menu');
    await this.chrome((id: string) => (document.getElementById('contentAreaContextMenu') as unknown as { activateItem(item: Element | null): void }).activateItem(document.getElementById(id)), ours);
  }

  /** A real mouse click, the kind the page cannot tell from a person's. */
  async clickAt(x: number, y: number, button: 0 | 2 = 0) {
    await this.send('WebDriver:PerformActions', {
      actions: [
        {
          type: 'pointer',
          id: 'mouse',
          parameters: { pointerType: 'mouse' },
          actions: [
            { type: 'pointerMove', duration: 0, x: Math.round(x), y: Math.round(y), origin: 'viewport' },
            { type: 'pointerDown', button },
            { type: 'pointerUp', button },
          ],
        },
      ],
    });
  }

  async type(text: string) {
    await this.send('WebDriver:PerformActions', {
      actions: [{ type: 'key', id: 'keys', actions: [...text].flatMap((value) => [{ type: 'keyDown', value }, { type: 'keyUp', value }]) }],
    });
  }

  async screenshot(path: string) {
    const png = await this.value('WebDriver:TakeScreenshot', { full: false, hash: false });
    writeFileSync(path, Buffer.from(String(png), 'base64'));
  }

  async close() {
    await this.send('Marionette:Quit', { flags: ['eForceQuit'] }).catch(() => this.child.kill());
    this.socket.destroy();
    if (this.child.exitCode === null) {
      await Promise.race([new Promise((done) => this.child.once('exit', done)), new Promise((done) => setTimeout(done, 5000))]);
    }
    if (this.child.exitCode === null) this.child.kill();
    rmSync(this.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
}

export const extensionPage = (path: string) => `moz-extension://${FIREFOX_UUID}${path}`;

/** One Firefox for all tests that run after each other. */
export const test = base.extend<object, { firefox: Firefox }>({
  firefox: [
    // eslint-disable-next-line no-empty-pattern -- Playwright wants the first argument written like this
    async ({}, use) => {
      const firefox = await Firefox.start('.output/firefox-mv3-test');
      await use(firefox);
      await firefox.close();
    },
    { scope: 'worker', timeout: 40_000 },
  ],
});
export { expect } from '@playwright/test';
