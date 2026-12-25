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

type Code<T> = ((...args: never[]) => T | Promise<T>) | string;

/** Functions are sent as text. The answer comes back in an envelope, because some errors get lost on the way. */
const asScript = (fn: Code<unknown>) => `const [args, done] = [Array.from(arguments).slice(0, -1), arguments[arguments.length - 1]];
  Promise.resolve().then(${typeof fn === 'string' ? `() => ${fn}` : `() => (${fn.toString()})(...args)`}).then((v) => done({ v }), (e) => done({ e: String(e) }));`;
function opened<T>(envelope: unknown): T {
  const { v, e } = envelope as { v: T; e?: string };
  if (e !== undefined) throw new Error(e);
  return v;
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
      // With a new profile, Firefox on Windows puts itself into the autostart and the start menu of the person who runs the
      // tests. The first line says that it is done already. A copy without an installer still makes one plain shortcut
      'browser.startup.windowsLaunchOnLogin.alreadyApplied': true,
      'browser.privateWindowSeparation.enabled': false,
      ...options.prefs,
    };
    writeFileSync(join(profile, 'user.js'), Object.entries(prefs).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});\n`).join(''));
    const child = spawn(path, ['--marionette', '--no-remote', '--profile', profile, ...(options.headless === false ? [] : ['--headless'])], {
      stdio: 'ignore',
      // Lets the tests press the toolbar button and look at the sidebar
      env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' },
    });
    try {
      const firefox = new Firefox(child, await this.reach(), profile);
      await new Promise((done) => setTimeout(done, 50));
      await firefox.send('WebDriver:NewSession', { capabilities: { alwaysMatch: { acceptInsecureCerts: true } } });
      await firefox.send('Addon:Install', { path: resolve(extension), temporary: true });
      return firefox;
    } catch (error) {
      child.kill();
      throw error;
    }
  }

  private static async reach(): Promise<Socket> {
    const end = Date.now() + 60_000;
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
  async run<T>(fn: Code<T>, ...args: unknown[]): Promise<T> {
    return opened<T>(await this.value('WebDriver:ExecuteAsyncScript', { script: asScript(fn), args, scriptTimeout: 30_000, newSandbox: true }));
  }

  /** Runs in the sidebar. It belongs to the browser's window and not to a tab, so the browser itself has to pass it on. */
  async inSidebar<T>(fn: Code<T>, ...args: unknown[]): Promise<T> {
    const pass = async (script: string, given: unknown[]) => {
      interface Remote { browsingContext: { currentWindowGlobal: { getActor(name: string): { executeScript(script: string, args: unknown[], options: object): Promise<unknown> } } } }
      const panel = document.querySelector<HTMLIFrameElement>('#sidebar')?.contentDocument?.getElementById('webext-panels-browser') as unknown as Remote;
      return panel.browsingContext.currentWindowGlobal.getActor('MarionetteCommands').executeScript(script, given, { async: true, timeout: 30_000 });
    };
    return opened<T>(await this.chrome(pass, asScript(fn), args));
  }

  /** Runs in the drawer: our own page in a frame, inside a part of the web page that is closed to the site. */
  async inDrawer<T>(fn: Code<T>, ...args: unknown[]): Promise<T> {
    const pass = async (script: string, given: unknown[]) => {
      interface Context { currentWindowGlobal: { documentURI: { spec: string }; getActor(name: string): { executeScript(script: string, args: unknown[], options: object): Promise<unknown> } } | null }
      const { gBrowser } = window as unknown as { gBrowser: { selectedBrowser: { browsingContext: { getAllBrowsingContextsInSubtree(): Context[] } } } };
      const all = gBrowser.selectedBrowser.browsingContext.getAllBrowsingContextsInSubtree();
      const drawer = all.find((c) => c.currentWindowGlobal?.documentURI.spec.includes('/drawer.html'));
      if (!drawer?.currentWindowGlobal) throw new Error('There is no drawer');
      return drawer.currentWindowGlobal.getActor('MarionetteCommands').executeScript(script, given, { async: true, timeout: 30_000 });
    };
    return opened<T>(await this.chrome(pass, asScript(fn), args));
  }

  drawerText(): Promise<string> {
    return this.inDrawer(() => document.body.innerText);
  }

  /** Waits until the drawer shows these words. */
  async drawerShows(words: string) {
    let last = '';
    await this.until(async () => (last = await this.drawerText()).includes(words), `"${words}" in the drawer`).catch((error: Error) => {
      throw new Error(`${error.message}. It shows: ${last.slice(0, 300)}`);
    });
  }

  /** Clicks the button with this name in the drawer, where a person would. */
  async clickInDrawer(name: string) {
    const inside = await this.inDrawer(async (wanted: string) => {
      const find = () => [...document.querySelectorAll('button')].find((e) => !e.disabled && (e.getAttribute('aria-label') ?? e.innerText).trim().split('\n')[0] === wanted);
      for (let i = 0; i < 100 && !find(); i++) await new Promise((done) => setTimeout(done, 50));
      const button = find();
      if (!button) throw new Error(`No "${wanted}" in: ${document.body.innerText.slice(0, 300)}`);
      button.scrollIntoView({ block: 'center' });
      await Promise.allSettled(document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished));
      const r = button.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }, name);
    const outside = await this.run(() => {
      const r = document.querySelector('bedrock-drawer')!.getBoundingClientRect();
      return { x: r.x, y: r.y };
    });
    await this.clickAt(outside.x + inside.x, outside.y + inside.y);
  }

  /** Where our button in the page is, once it is there. */
  async buttonAt(): Promise<{ x: number; y: number }> {
    const at = () => {
      const host = document.querySelector<HTMLElement>('bedrock-button');
      const r = host?.getBoundingClientRect();
      return host?.style.visibility === 'visible' && r ? { x: r.x, y: r.y } : null;
    };
    await this.until(async () => (await this.run(at)) !== null, 'the button in the page');
    return (await this.run(at))!;
  }

  async pressButton() {
    const { x, y } = await this.buttonAt();
    await this.clickAt(x + 16, y + 16);
  }

  /** Sends a message the way the panel does and returns the answer. In a tab, the test has to be in one of the extension's pages. */
  async ask<T>(message: object, from: 'sidebar' | 'tab' = 'sidebar'): Promise<T> {
    const send = async (json: string) => {
      const { browser } = globalThis as unknown as { browser: { windows: { getCurrent(): Promise<{ id: number }> }; runtime: { sendMessage(m: object): Promise<unknown> } } };
      const windowId = (await browser.windows.getCurrent()).id;
      return JSON.stringify(await browser.runtime.sendMessage({ windowId, ...(JSON.parse(json) as object), requestId: crypto.randomUUID() }));
    };
    const answer = await (from === 'tab' ? this.run(send, JSON.stringify(message)) : this.inSidebar(send, JSON.stringify(message)));
    const envelope = JSON.parse(answer) as { ok: boolean; value?: T };
    if (!envelope?.ok) throw new Error(`Refused: ${answer}`);
    return envelope.value as T;
  }

  /** Runs next to our own script in the page of this tab, with exactly its rights. The test has to be in that tab. */
  async asContentScript<T>(fn: () => Promise<T>): Promise<T> {
    const page = await this.current();
    const url = await this.run(() => location.href);
    await this.openExtensionPage('/options.html');
    const answer = await this.run<string>(`(async () => {
      const [tab] = (await browser.tabs.query({})).filter((t) => t.url === ${JSON.stringify(url)});
      const [{ result, error }] = await browser.scripting.executeScript({ target: { tabId: tab.id }, func: ${fn.toString()} });
      if (error) throw error;
      return JSON.stringify(result);
    })()`);
    await this.closeTab();
    await this.switchTo(page);
    return JSON.parse(answer) as T;
  }

  /** What was copied last. A Firefox without a window has a clipboard of its own, so nothing of the person's is read. */
  clipboard(): Promise<string> {
    return this.chrome(() => {
      interface Transfer { init(context: null): void; addDataFlavor(flavor: string): void; getTransferData(flavor: string, out: { value?: { QueryInterface(type: unknown): { data: string } } }): void }
      const { Components, Services } = globalThis as unknown as {
        Components: { classes: Record<string, { createInstance(type: unknown): Transfer }>; interfaces: Record<string, unknown> };
        Services: { clipboard: { getData(into: Transfer, which: number): void; kGlobalClipboard: number } };
      };
      const transfer = Components.classes['@mozilla.org/widget/transferable;1']!.createInstance(Components.interfaces.nsITransferable);
      transfer.init(null);
      transfer.addDataFlavor('text/plain');
      Services.clipboard.getData(transfer, Services.clipboard.kGlobalClipboard);
      const out: Parameters<Transfer['getTransferData']>[1] = {};
      transfer.getTransferData('text/plain', out);
      return out.value!.QueryInterface(Components.interfaces.nsISupportsString).data;
    });
  }

  /** The addresses of all open tabs, also of those that could not be loaded. */
  tabs(): Promise<string[]> {
    return this.chrome(() => (window as unknown as { gBrowser: { browsers: { currentURI: { spec: string } }[] } }).gBrowser.browsers.map((b) => b.currentURI.spec));
  }

  /** Runs in the browser itself: toolbar, sidebar, tabs. */
  async chrome<T>(fn: Code<T>, ...args: unknown[]): Promise<T> {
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

  /** Closes the panel and forgets drafts, settings and recent prompts. */
  async forget() {
    // While it closes, it saves what it shows
    if (await this.sidebarOpen()) await this.closeSidebar();
    if (await this.run(() => document.querySelector('bedrock-drawer') !== null)) await this.goto('about:blank');
    await this.openExtensionPage('/options.html');
    await this.run(async () => {
      const { browser } = globalThis as unknown as { browser: { storage: Record<'local' | 'session', { clear(): Promise<void> }> } };
      await Promise.all([browser.storage.local.clear(), browser.storage.session.clear()]);
    });
    await this.closeTab();
    const [first] = await this.handles();
    if (first) await this.switchTo(first);
  }

  /** What the person sees in the sidebar. */
  sidebarText(): Promise<string> {
    return this.inSidebar(() => document.body.innerText);
  }

  /** Waits until the sidebar is open and shows something. */
  sidebarReady(): Promise<void> {
    return this.until(async () => (await this.sidebarOpen()) && (await this.sidebarText()) !== '', 'the sidebar');
  }

  /** Which page gets the keys that the person presses now. */
  keyboardIn(): Promise<string> {
    return this.chrome(() => {
      const { focus } = (globalThis as unknown as { Services: { focus: { focusedContentBrowsingContext: { currentWindowGlobal: { documentURI: { spec: string } } } | null } } }).Services;
      return focus.focusedContentBrowsingContext?.currentWindowGlobal.documentURI.spec ?? '';
    });
  }

  /** The keys that the person presses now go to the sidebar. */
  async sidebarHasKeyboard(): Promise<boolean> {
    return (await this.keyboardIn()).endsWith('/sidepanel.html');
  }

  sidebarWidth(width: number): Promise<void> {
    return this.chrome((w: number) => document.getElementById('sidebar-box')?.style.setProperty('width', `${w}px`), width);
  }

  /**
   * Presses keys one after the other, in the browser and not only in the page. So menus, shortcuts and the sidebar get
   * them. `Shift+Tab` and `Alt+w` hold the first key.
   */
  press(...keys: string[]): Promise<void> {
    return this.chrome((all: string[]) => {
      interface Processor {
        beginInputTransactionForTests(win: Window): boolean;
        keydown(event: KeyboardEvent): number;
        keyup(event: KeyboardEvent): void;
      }
      const { classes, interfaces } = (globalThis as unknown as { Components: { classes: Record<string, { createInstance(type: unknown): Processor }>; interfaces: Record<string, unknown> } }).Components;
      const keys = classes['@mozilla.org/text-input-processor;1']!.createInstance(interfaces.nsITextInputProcessor);
      keys.beginInputTransactionForTests(window);
      const CODES: Record<string, number> = { Alt: 18, Shift: 16, Tab: 9, Enter: 13, Escape: 27, ArrowDown: 40, Space: 32, F6: 117 };
      const event = (name: string) => new window.KeyboardEvent('', { key: name === 'Space' ? ' ' : name, code: /^[a-z]$/i.test(name) ? `Key${name.toUpperCase()}` : '', keyCode: CODES[name] ?? (/^[a-z0-9]$/i.test(name) ? name.toUpperCase().charCodeAt(0) : 0) });
      for (const each of all) {
        const [held, name] = each.includes('+') && each.length > 1 ? each.split('+').map(event) : [null, event(each)];
        if (held) keys.keydown(held);
        keys.keydown(name!);
        keys.keyup(name!);
        if (held) keys.keyup(held);
      }
    }, keys);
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

/** One Firefox for all tests that run after each other. `prefs`: what the person has set in the browser or in the system. */
export const test = base.extend<object, { firefox: Firefox; prefs: Record<string, string | number | boolean> }>({
  prefs: [{}, { scope: 'worker', option: true }],
  firefox: [
    async ({ prefs }, use) => {
      const firefox = await Firefox.start('.output/firefox-mv3-test', { prefs });
      await use(firefox);
      await firefox.close();
    },
    // On a busy machine the browser needs long to start and to close, and both count here
    { scope: 'worker', timeout: 150_000 },
  ],
});
export { expect } from '@playwright/test';
