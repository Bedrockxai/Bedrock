/**
 * Tries the extension on the live pages the way a person would: types one line, presses the button, answers, puts the
 * prompt into the box and takes it out again. It never sends anything. Run by hand, one browser at a time:
 *
 *   node tests/e2e/live.ts chrome bolt v0      (or msedge, or firefox with FIREFOX_PATH)
 *
 * No account is used. Questions and prompt come from the stand-in server of the tests. What it prints belongs in
 * docs/TEST_MATRIX.md. When a site asks whether a person is there, it stops.
 */
import { mkdirSync } from 'node:fs';
import { PLANTS, seen, WRITTEN } from './api.ts';
import { launch, type SidePanel } from './chromium.ts';
import { Firefox } from './firefox.ts';
import { over } from './inPage.ts';
import { startServer } from './server.ts';

const PAGES: Record<string, [name: string, url: string]> = { bolt: ['Bolt', 'https://bolt.new/'], v0: ['v0', 'https://v0.app/'] };
const PICTURES = '.output/live';

type InPage = <T>(fn: (...args: never[]) => T, ...args: unknown[]) => Promise<T>;
interface Visitor {
  open(url: string): Promise<void>;
  resize(width: number): Promise<void>;
  run: InPage;
  click(x: number, y: number): Promise<void>;
  type(words: string): Promise<void>;
  picture(path: string): Promise<void>;
  /** What has opened after the press. */
  panel(): Promise<{ kind: string; text(): Promise<string>; click(name: string): Promise<void> }>;
  /** Requests of the page that held the person's words. */
  told(): string[];
  close(): Promise<void>;
}

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
async function until<T>(get: () => Promise<T>, good: (value: T) => boolean, what: string, ms: number): Promise<T> {
  const end = Date.now() + ms;
  let last = await get();
  while (!good(last)) {
    if (Date.now() > end) throw new Error(`Waited too long for ${what}. Last: ${JSON.stringify(last)?.slice(0, 300)}`);
    await wait(100);
    last = await get();
  }
  return last;
}

async function chromiumVisitor(channel: 'chrome' | 'msedge'): Promise<Visitor> {
  const extension = await launch(undefined, { channel });
  const page = await extension.context.newPage();
  const told: string[] = [];
  page.on('request', (r) => decodeURIComponent((r.postData() ?? '').replaceAll('%', '%25')).includes('plant needs water') && told.push(`${r.method()} ${new URL(r.url()).host}${new URL(r.url()).pathname}`));
  return {
    open: async (url) => void (await page.goto(url, { waitUntil: 'commit' })),
    resize: (width) => page.setViewportSize({ width, height: 800 }),
    run: (fn, ...args) => page.evaluate(`(${fn.toString()})(...${JSON.stringify(args)})`),
    click: (x, y) => page.mouse.click(x, y),
    type: (words) => page.keyboard.type(words),
    picture: async (path) => void (await page.screenshot({ path })),
    async panel() {
      const small = () => extension.context.pages().find((p) => p.url().includes('/window.html'));
      await until(async () => (await extension.sidePanelOpen()) || Boolean(small()), Boolean, 'a panel', 8000);
      const window = small();
      if (window) return { kind: 'window', text: () => window.locator('body').innerText(), click: (name) => window.getByRole('button', { name, exact: true }).first().click() };
      const side: SidePanel = await extension.sidePanel();
      return { kind: 'side panel', text: () => side.text(), click: (name) => side.click(name) };
    },
    told: () => told,
    close: () => extension.close(),
  };
}

async function firefoxVisitor(): Promise<Visitor> {
  // Firefox keeps public sites away from servers on this computer, and here that is the stand-in. The real one is not
  const firefox = await Firefox.start('.output/firefox-mv3-test', { prefs: { 'network.lna.blocking': false } });
  // Only the box matters, and some of the rest takes very long
  await firefox.send('WebDriver:SetTimeouts', { pageLoad: 30_000 });
  return {
    open: (url) => firefox.goto(url).catch((error: Error) => console.log(`  (${error.message.slice(0, 80)})`)),
    resize: async (width) => void (await firefox.send('WebDriver:SetWindowRect', { width, height: 900 })),
    run: (fn, ...args) => firefox.run(fn as never, ...args),
    click: (x, y) => firefox.clickAt(x, y),
    type: (words) => firefox.type(words),
    picture: (path) => firefox.screenshot(path),
    async panel() {
      const before = (await firefox.handles()).length;
      await until(async () => (await firefox.drawerText().catch(() => '')) !== '' || (await firefox.handles()).length > before, Boolean, 'a panel', 8000);
      if ((await firefox.handles()).length > before) throw new Error('The window opened instead of the drawer');
      return { kind: 'drawer', text: () => firefox.drawerText(), click: (name) => firefox.clickInDrawer(name) };
    },
    told: () => ['not recorded in Firefox'],
    close: () => firefox.close(),
  };
}

// These run in the page
const box = () => {
  const field = [...document.querySelectorAll<HTMLElement>('[role="textbox"]')].find((e) => e.getBoundingClientRect().width > 0);
  const r = field?.getBoundingClientRect();
  return r ? { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) } : null;
};
const button = () => {
  const host = document.querySelector<HTMLElement>('bedrock-button');
  const r = host?.getBoundingClientRect();
  return host?.style.visibility === 'visible' && r ? { x: Math.round(r.x), y: Math.round(r.y) } : null;
};
const words = () => [...document.querySelectorAll<HTMLElement>('[role="textbox"]')].find((e) => e.getBoundingClientRect().width > 0)?.innerText ?? '';
const page = () => ({ url: location.href, title: document.title, width: innerWidth });

/** Characters that nobody sees. v0's own editor puts one next to words that look like an address. */
const HIDDEN = /[\u200b\u2060\ufeff]/g;
/** Every line that is not empty, exactly as it is. */
const lines = (text: string) => text.replace(HIDDEN, '').replaceAll('\u00a0', ' ').split('\n').map((line) => line.trimEnd()).filter(Boolean);

async function visit(visitor: Visitor, browser: string, site: string) {
  const [name, url] = PAGES[site]!;
  const say = (what: string, result: unknown) => console.log(`${browser} ${site} | ${what}: ${typeof result === 'string' ? result : JSON.stringify(result)}`);
  await visitor.resize(1280);
  await visitor.open(url);
  await until(async () => ((await visitor.run(page)).title.includes('Just a moment') ? 'asks' : (await visitor.run(box)) ? 'box' : ''), Boolean, 'the text box', 45_000);
  if (!(await visitor.run(box))) return say('stopped', 'the site asks whether a person is there');
  const since = Date.now();
  await until(() => visitor.run(button), Boolean, 'our button', 15_000);
  say('button after the box', `${Date.now() - since} ms`);
  await wait(3000);
  for (const width of [390, 1280]) {
    await visitor.resize(width);
    await wait(1500);
    // A page that is still loading is slow to answer, and the button waits for it
    await until(() => visitor.run(button), Boolean, 'the button after a new width', 8000).catch(() => null);
    say(`placed at ${(await visitor.run(page)).width} px`, { box: await visitor.run(box), button: await visitor.run(button), over: (await visitor.run(button)) ? await visitor.run(over, 'bedrock-button') : 'no button' });
    await visitor.picture(`${PICTURES}/${browser}-${site}-${width}.png`);
  }
  const { url: before } = await visitor.run(page);
  const at = (await visitor.run(box))!;
  await visitor.click(at.x + 40, at.y + 12);
  await visitor.type(PLANTS);
  await until(() => visitor.run(words), (text) => text.trim() === PLANTS, 'the typed line', 5000);
  const press = (await visitor.run(button))!;
  const pressed = Date.now();
  await visitor.click(press.x + 16, press.y + 16);
  const panel = await visitor.panel();
  const shows = (text: string) => until(() => panel.text().catch(() => ''), (t) => t.includes(text), `"${text}" in the panel`, 12_000);
  const read = (await shows('1/4')).includes(PLANTS);
  say('read', `${panel.kind}, first question after ${Date.now() - pressed} ms, the line is ${read ? 'there' : 'MISSING'}`);
  for (let i = 1; i <= 4; i++) {
    await shows(`${i}/4`);
    await panel.click('Skip');
  }
  await shows('Ready when you are');
  await panel.click('Write my prompt');
  await shows(`Insert into ${name}`);
  await panel.click(`Insert into ${name}`);
  await shows('Inserted.');
  await wait(1500);
  const inserted = await visitor.run(words);
  const [wanted, found] = [lines(WRITTEN), lines(inserted)];
  say('insert', { characters: WRITTEN.length, lines: wanted.length, same: wanted.length === found.length && wanted.every((line, i) => line === found[i]), hidden: inserted.match(HIDDEN)?.length ?? 0 });
  await visitor.picture(`${PICTURES}/${browser}-${site}-inserted.png`);
  await panel.click('Undo');
  await shows('Your text is back');
  say('undo', { same: (await visitor.run(words)).trim() === PLANTS });
  say('sent', { address: (await visitor.run(page)).url === before ? 'the same' : (await visitor.run(page)).url, requests: visitor.told() });
  // Browsers add this by themselves
  say('our server saw', { origin: seen.at(-1)?.headers.origin, referer: seen.at(-1)?.headers.referer });
}

const [browser, ...sites] = process.argv.slice(2);
if (!(browser === 'chrome' || browser === 'msedge' || browser === 'firefox') || !sites.length || sites.some((s) => !PAGES[s])) throw new Error('Use: node tests/e2e/live.ts chrome|msedge|firefox bolt v0');
mkdirSync(PICTURES, { recursive: true });
const server = await startServer();
let failed = false;
for (const site of sites) {
  const visitor = await (browser === 'firefox' ? firefoxVisitor() : chromiumVisitor(browser));
  try {
    await visit(visitor, browser, site);
  } catch (error) {
    failed = true;
    console.log(`${browser} ${site} | FAILED: ${error instanceof Error ? error.message : String(error)}`);
    await visitor.picture(`${PICTURES}/${browser}-${site}-failed.png`).catch(() => undefined);
  } finally {
    await visitor.close();
  }
}
server.close();
process.exit(failed ? 1 : 0);
