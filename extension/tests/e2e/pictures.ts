/**
 * Takes a picture of every screen of the panel: node tests/e2e/pictures.ts
 * They go to docs/screens. The state "loading" and the others that move are taken while they move.
 *
 * With "forced", the browser chooses the colours as it does for people who have set a contrast theme in Windows. Those
 * pictures go to test-results, to be looked at and thrown away.
 */
import { mkdirSync } from 'node:fs';
import { launch } from './chromium.ts';
import { checkFresh } from './fresh.ts';
import { settled } from './inPage.ts';
import { startServer } from './server.ts';
import { show, STATES } from './states.ts';

const forced = process.argv.includes('forced');
const OUT = forced ? 'test-results/forced-colours' : 'docs/screens';
/** The size of a side panel on a laptop. */
const SIZE = { width: 400, height: 760 };
/** The greeting, the ideas and the list of prompts follow the clock. So a new picture only differs where the screen does. */
const NOW = new Date('2026-12-25T15:30:00');

checkFresh();
mkdirSync(OUT, { recursive: true });
const server = await startServer();
const extension = await launch();
try {
  const page = await extension.context.newPage();
  await page.setViewportSize(SIZE);
  await page.addInitScript((start) => {
    const Real = Date;
    const shift = start - Real.now();
    globalThis.Date = class extends Real {
      constructor(...given: [] | [number]) {
        super(given.length ? given[0] : Real.now() + shift);
      }
      static override now = () => Real.now() + shift;
    } as DateConstructor;
  }, NOW.getTime());
  for (const [i, state] of STATES.entries()) {
    await show(page, extension.id, state, 9000 + i, NOW.getTime());
    // On every page anew, because Chromium remembers the wish but forgets the colours
    if (forced) for (const forcedColors of ['none', 'active'] as const) await page.emulateMedia({ forcedColors, colorScheme: 'dark' });
    // Nothing under the mouse, and no words that only tell the stand-in server what to do
    await page.mouse.move(0, 0);
    await page.evaluate(() => {
      const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let text = texts.nextNode(); text; text = texts.nextNode()) text.nodeValue = text.nodeValue?.replace(/ \[(slow|write:endless)\]/, '') ?? '';
    });
    await page.evaluate(settled);
    await page.screenshot({ path: `${OUT}/${state.name}.png`, animations: 'disabled' });
  }
  console.log(`${STATES.length} pictures in ${OUT}`);
} finally {
  await extension.close();
  server.closeAllConnections();
  server.close();
}
