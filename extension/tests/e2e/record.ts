/**
 * Draws the text box of a live page into tests/fixtures/sites/<site>/<state>.html. Run by hand when a site has changed:
 *
 *   node tests/e2e/record.ts bolt v0
 *
 * It opens the page without an account, types nothing and sends nothing. Sites that first want to know whether a person
 * is there (ChatGPT, Claude and Lovable) are not opened: getting around such a check is not ours to do. Their drawings
 * come from the check build in a person's own browser (docs/TEST_MATRIX.md).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { sketch } from '../../src/check/sketch.ts';

const PAGES: Record<string, string> = { bolt: 'https://bolt.new/', v0: 'https://v0.app/' };
const STATES = { wide: { width: 1280, height: 800 }, narrow: { width: 390, height: 800 } };

const browser = await chromium.launch();
try {
  for (const site of process.argv.slice(2)) {
    const url = PAGES[site];
    if (!url) throw new Error(`Only ${Object.keys(PAGES).join(' and ')} can be recorded, not ${site}`);
    await Promise.all(
      Object.entries(STATES).map(async ([state, viewport]) => {
        const page = await browser.newPage({ viewport });
        // Not until everything is loaded: only the box matters, and some of the rest takes very long
        await page.goto(url, { waitUntil: 'commit' });
        await page.getByRole('textbox').first().waitFor({ timeout: 45_000 });
        // Until the last part has found its place
        await page.waitForTimeout(4000);
        const drawing = await page.evaluate(`(() => {
          const sketch = ${sketch.toString()};
          const field = document.querySelector('[role="textbox"]');
          let card = field;
          while (card.parentElement && ![...card.querySelectorAll('button')].some((b) => b.getBoundingClientRect().width > 0)) card = card.parentElement;
          return sketch(field, card);
        })()`);
        const folder = `tests/fixtures/sites/${site}`;
        mkdirSync(folder, { recursive: true });
        const about = `<!-- ${url} without an account, ${viewport.width} by ${viewport.height}, ${new Date().toISOString().slice(0, 10)}. Drawn by tests/e2e/record.ts -->`;
        writeFileSync(`${folder}/${state}.html`, `${about}\n${String(drawing)}\n`);
        console.log(site, state, String(drawing).length);
        await page.close();
      }),
    );
  }
} finally {
  await browser.close();
}
