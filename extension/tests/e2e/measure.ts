/**
 * Measures what the extension costs: time in the page, time until the panel is there, long tasks and memory. Run by
 * hand on a quiet computer, after a build (node scripts/build-all.mjs --test):
 *
 *   node tests/e2e/measure.ts            the panel, with the stand-in server
 *   node tests/e2e/measure.ts live       our script on the real pages of Bolt and v0, signed out, nothing is sent
 *
 * The numbers belong in HANDOFF.md. The budgets are the ones of the brief.
 */
import { execFileSync } from 'node:child_process';
import type { Browser } from '@playwright/test';
import { PLANTS } from './api.ts';
import { launch, onSite, pressButton, type Extension, type SidePanel } from './chromium.ts';
import { startServer } from './server.ts';

interface Event {
  name: string;
  ph: string;
  pid: number;
  tid: number;
  ts: number;
  dur?: number;
  args?: { data?: { url?: string; fileName?: string; name?: string } & Record<string, unknown>; name?: string };
}
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const middle = (all: number[]) => [...all].sort((a, b) => a - b)[Math.floor(all.length / 2)] ?? Number.NaN;
const ms = (n: number) => `${n.toFixed(1)} ms`;
const line = (what: string, result: string, budget: string) => console.log(`${what.padEnd(58)} ${result.padEnd(34)} budget ${budget}`);

/** Everything the browser did in the meantime. */
async function traced(browser: Browser, work: () => Promise<void>): Promise<Event[]> {
  await browser.startTracing(undefined, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', '__metadata'] });
  await work();
  return (JSON.parse((await browser.stopTracing()).toString()) as { traceEvents: Event[] }).traceEvents;
}

/** Time in which code of the extension ran in web pages, in milliseconds. Calls inside of other calls count once. */
function ours(events: Event[], id: string, page: (event: Event) => boolean = () => true): { total: number; longest: number; calls: number } {
  const mine = events
    .filter((e) => e.ph === 'X' && page(e) && (e.args?.data?.url ?? e.args?.data?.fileName ?? '').startsWith(`chrome-extension://${id}/`))
    .sort((a, b) => a.ts - b.ts);
  let total = 0;
  let longest = 0;
  let calls = 0;
  const until = new Map<string, number>();
  for (const { pid, tid, ts, dur = 0 } of mine) {
    const thread = `${pid}/${tid}`;
    if (ts < (until.get(thread) ?? 0)) continue;
    until.set(thread, ts + dur);
    total += dur / 1000;
    longest = Math.max(longest, dur / 1000);
    calls++;
  }
  return { total, longest, calls };
}

/** Loads a page and waits until five seconds after the button is there. */
async function loaded(extension: Extension, browser: Browser, url: string) {
  const page = await extension.context.newPage();
  const events = await traced(browser, async () => {
    await page.goto(url, { waitUntil: 'commit' });
    await page.waitForFunction(() => document.querySelector<HTMLElement>('bedrock-button')?.style.visibility === 'visible', null, { timeout: 45_000 });
    await wait(5000);
  });
  const starts = events.filter((e) => e.name === 'EvaluateScript' && e.args?.data?.url?.startsWith(`chrome-extension://${extension.id}/`)).length;
  if (starts !== 1) throw new Error(`Our script started ${starts} times in ${url}, so its time says nothing`);
  return { page, ...ours(events, extension.id) };
}

async function live() {
  const extension = await launch('.output/chrome-mv3', { channel: 'chrome' });
  const browser = extension.context.browser()!;
  try {
    // Installing also puts the script into the pages that are open. A page that loads in that very moment gets it twice
    await wait(2500);
    for (const url of ['https://bolt.new/', 'https://v0.app/']) {
      const loads = [await loaded(extension, browser, url)];
      while (loads.length < 3) {
        await loads.at(-1)!.page.close();
        loads.push(await loaded(extension, browser, url));
      }
      const all = (key: 'total' | 'longest') => `${ms(middle(loads.map((l) => l[key])))} (${loads.map((l) => l[key].toFixed(1)).join(', ')})`;
      line(`${new URL(url).host}: our script while the page loads and 5 s more`, all('total'), '20 ms');
      line(`${new URL(url).host}: its longest piece`, all('longest'), 'in the line above');

      const { page } = loads.at(-1)!;
      await page.locator('[role="textbox"]:visible').first().click();
      await wait(1000);
      const words = `${PLANTS} and sends me a friendly note in the morning`;
      const typing = await traced(browser, () => page.keyboard.type(words, { delay: 60 }));
      const typed = ours(typing, extension.id);
      line(`${new URL(url).host}: our script while ${words.length} keys are typed`, `${ms(typed.total)}, ${ms(typed.total / words.length)} per key`, 'no listener on each key');
      await page.close();
    }
  } finally {
    await extension.close();
  }
}

/** Presses the button on an empty box, so the panel opens on its first screen, and asks both pages when things happened. */
async function opening(extension: Extension): Promise<{ visible: number; usable: number }> {
  await extension.closeSidePanel();
  const page = await onSite(extension, 'prosemirror.html');
  await page.evaluate(() => addEventListener('click', (event) => (document.documentElement.dataset.pressed = String(performance.timeOrigin + event.timeStamp)), true));
  await pressButton(page);
  const panel = await extension.sidePanel();
  await panel.until((text) => text.includes('What do you want to build?'), 'the first screen');
  await wait(300);
  const pressed = await page.evaluate(() => Number(document.documentElement.dataset.pressed));
  const times = await panel.run(() => {
    const paint = Object.fromEntries(performance.getEntriesByType('paint').map((e) => [e.name, performance.timeOrigin + e.startTime]));
    return { visible: paint['first-paint'], usable: paint['first-contentful-paint'], focused: document.activeElement?.tagName };
  });
  if (times.focused !== 'TEXTAREA') throw new Error(`The cursor is not in the composer but in ${times.focused}`);
  await page.close();
  return { visible: times.visible! - pressed, usable: times.usable! - pressed };
}

const heap = async (panel: SidePanel): Promise<number> => {
  for (let i = 0; i < 3; i++) await panel.send('HeapProfiler.collectGarbage');
  const { metrics } = (await panel.send('Performance.getMetrics')).result as unknown as { metrics: { name: string; value: number }[] };
  return (metrics.find((m) => m.name === 'JSHeapUsedSize')?.value ?? 0) / 1024 / 1024;
};
/** What the computer has given to the process of the extension's pages. Windows only. */
function processMemory(): string {
  if (process.platform !== 'win32') return 'not measured here';
  const script = `Get-CimInstance Win32_Process -Filter "Name='chrome.exe' OR Name='chrome-headless-shell.exe'" | Where-Object { $_.CommandLine -match '--extension-process' -and $_.CommandLine -match 'bedrock-chromium-|ms-playwright' } | ForEach-Object { (Get-Process -Id $_.ProcessId).PrivateMemorySize64 }`;
  const all = execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).split(/\s+/).filter(Boolean).map((n) => Number(n) / 1024 / 1024);
  return all.length ? `${all.map((n) => n.toFixed(0)).join(' + ')} MB` : 'not found';
}

async function panel() {
  const server = await startServer();
  const extension = await launch();
  const browser = extension.context.browser()!;
  try {
    const rounds: { visible: number; usable: number }[] = [];
    for (let i = 0; i < 7; i++) rounds.push(await opening(extension));
    const of = (key: 'visible' | 'usable') => rounds.map((r) => r[key]);
    const all = (key: 'visible' | 'usable') => `${middle(of(key)).toFixed(0)} ms (${of(key).map((n) => n.toFixed(0)).join(', ')})`;
    line('press to visible panel, middle of 7', all('visible'), '300 ms');
    line('press to usable composer, middle of 7', all('usable'), '600 ms');

    await extension.forget();
    const page = await onSite(extension, 'prosemirror.html', PLANTS);
    await pressButton(page);
    const side = await extension.sidePanel();
    await side.send('Performance.enable');
    await side.send('HeapProfiler.enable');
    await side.run(() => {
      const tasks: number[] = [];
      Object.assign(globalThis, { tasks });
      new PerformanceObserver((list) => tasks.push(...list.getEntries().map((e) => e.duration))).observe({ type: 'longtask' });
    });
    const longest: number[] = [];
    let before = 0;
    for (let round = 1; round <= 10; round++) {
      for (let i = 1; i <= 4; i++) {
        await side.until((text) => text.includes(`${i}/4`), `question ${i}`);
        await side.click('Skip');
      }
      await side.until((text) => text.includes('Ready when you are'), 'the review');
      if (round === 1) before = await heap(side);
      const events = await traced(browser, async () => {
        await side.click('Write my prompt');
        await side.until((text) => text.includes('Insert into '), 'the whole prompt', 30_000);
      });
      // The process of the panel is the one in which the code of the panel ran
      const home = events.find((e) => (e.args?.data?.url ?? '').startsWith(`chrome-extension://${extension.id}/chunks/`));
      if (!home) throw new Error('The panel did nothing');
      const tasks = events.filter((e) => e.name === 'RunTask' && e.pid === home.pid && e.tid === home.tid).map((e) => (e.dur ?? 0) / 1000);
      longest.push(Math.max(...tasks));
      if (round < 10) {
        await side.click('New prompt');
        await side.until((text) => text.includes('What do you want to build?'), 'the first screen');
        await side.run(() => document.querySelector('textarea')!.focus());
        await side.send('Input.insertText', { text: `${PLANTS} ${round}` });
        await side.click('Ask the questions');
      }
    }
    line('longest task while a prompt of 12,581 characters arrives', `${ms(middle(longest))} (${longest.map((n) => n.toFixed(0)).join(', ')})`, '50 ms');
    line('tasks over 50 ms in all ten', JSON.stringify((await side.run(() => (globalThis as unknown as { tasks: number[] }).tasks)).map(Math.round)), 'none');
    line('memory of the panel after 10 prompts, own objects', `${(await heap(side)).toFixed(1)} MB, ${before.toFixed(1)} MB before`, '120 MB');
    line('the same, the whole process', processMemory(), '120 MB');
  } finally {
    await extension.close();
    server.close();
  }
}

await (process.argv[2] === 'live' ? live() : panel());
process.exit(0);
