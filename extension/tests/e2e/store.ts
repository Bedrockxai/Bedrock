/**
 * Takes the pictures for the stores: node tests/e2e/store.ts
 *
 * They show the real extension in the installed Chrome, next to the live page of Bolt, signed out. The questions and the
 * prompt are the ones that the real server once wrote for this idea (tests/fixtures/api). Nothing is sent to Bolt.
 * Chrome does not let a script photograph its whole window, so the page and the side panel are photographed one after
 * the other and put next to each other, at the sizes they have in the window.
 */
import { mkdirSync, readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { ask, PLANTS } from './api.ts';
import { buttonAt, launch, pressButton, type SidePanel } from './chromium.ts';
import { checkFresh } from './fresh.ts';
import { startServer } from './server.ts';

const OUT = 'docs/store';
/** What Chrome, Edge and Firefox all take. */
const SIZE = { width: 1280, height: 800 };
const PANEL = 400;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const data = (type: string, bytes: string) => `data:${type};base64,${bytes}`;
const file = (type: string, path: string) => data(type, readFileSync(path, 'base64'));

checkFresh();
mkdirSync(OUT, { recursive: true });
ask.questions = (JSON.parse(readFileSync('tests/fixtures/api/questions.json', 'utf8')) as { questions: object[] }).questions;
const server = await startServer();
const extension = await launch(undefined, { channel: 'chrome' });

async function together(page: Page, panel: SidePanel, name: string) {
  await wait(700);
  const left = (await page.screenshot()).toString('base64');
  await panel.send('Emulation.setDeviceMetricsOverride', { width: PANEL, height: SIZE.height, deviceScaleFactor: 1, mobile: false });
  await wait(300);
  const reply = (await panel.send('Page.captureScreenshot', { format: 'png' })).result as unknown as { data?: string } | undefined;
  if (!reply?.data) throw new Error('The panel could not be photographed');
  await draw(`<img src="${data('image/png', left)}"><i></i><img src="${data('image/png', reply.data)}">`, SIZE, name);
}

/** Puts something on a page of its own and takes a picture of that. */
async function draw(html: string, size: { width: number; height: number }, name: string) {
  const sheet = await extension.context.newPage();
  await sheet.setViewportSize(size);
  await sheet.setContent(`<style>body{margin:0;display:flex;background:#000}i{width:1px;background:#2a2f31}img{display:block}</style>${html}`);
  await sheet.evaluate(async () => {
    await Promise.all([...document.images].map((image) => image.decode()));
    await document.fonts.ready;
  });
  await sheet.screenshot({ path: `${OUT}/${name}.png` });
  await sheet.close();
}

try {
  const page = await extension.context.newPage();
  await page.setViewportSize(SIZE);
  await page.goto('https://bolt.new/', { waitUntil: 'commit' });
  await page.waitForFunction(() => document.querySelector<HTMLElement>('bedrock-button')?.style.visibility === 'visible', null, { timeout: 45_000 });
  await page.locator('[role="textbox"]:visible').first().click();
  await page.keyboard.type(PLANTS);
  await wait(3000);
  await buttonAt(page);
  await page.screenshot({ path: `${OUT}/1-your-line.png` });

  await page.setViewportSize({ width: SIZE.width - PANEL - 1, height: SIZE.height });
  await wait(1500);
  await pressButton(page);
  const panel = await extension.sidePanel();
  await panel.until((text) => text.includes('1/3'), 'the first question', 15_000);
  await page.mouse.move(5, 5);
  await together(page, panel, '2-a-question');

  await panel.click('Mobile app for iOS and Android');
  await panel.until((text) => text.includes('2/3'), 'the second question');
  await panel.click('Custom manual schedules I set for each plant');
  await panel.until((text) => text.includes('3/3'), 'the third question');
  await panel.click('Push notifications on my phone');
  await panel.until((text) => text.includes('Ready when you are'), 'the review');
  await together(page, panel, '3-ready-when-you-are');

  await panel.click('Write my prompt');
  await panel.until((text) => text.includes('Insert into Bolt'), 'the prompt', 30_000);
  // Both show the beginning of the prompt, as after turning the wheel of the mouse
  await panel.run(() => document.querySelector('main')?.scrollTo({ top: 0 }));
  await together(page, panel, '4-your-prompt');

  await panel.click('Insert into Bolt');
  await panel.until((text) => text.includes('Inserted.'), 'the word that it is in the page', 15_000);
  await page.mouse.move(440, 400);
  await page.mouse.wheel(0, -100_000);
  await together(page, panel, '5-in-the-text-box');

  // The small tile. Stores show it in lists, often at half its size, so it holds the logo and three words
  const font = `<style>@font-face{font-family:S;font-weight:300 700;src:url(${file('font/woff2', 'public/fonts/space-grotesk-latin.woff2')})}
    div{width:440px;height:280px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:22px;background:#0b1413;color:#fff;font:600 34px S;letter-spacing:-.02em}</style>`;
  await draw(`${font}<div><img src="${file('image/png', 'public/icon/128.png')}" width="112" height="112">Bedrock asks first.</div>`, { width: 440, height: 280 }, 'tile-440x280');
  console.log(`Pictures in ${OUT}`);
} finally {
  await extension.close();
  server.closeAllConnections();
  server.close();
}
