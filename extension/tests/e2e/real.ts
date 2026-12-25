import { launch } from './chromium.ts';
import { IDEA } from './samples.ts';
import { ORIGIN, startServer } from './server.ts';

/**
 * One prompt with the package for the store and the real server, from the box of a page and back into it. Only by hand
 * and only before a release, because it costs two AI requests: node scripts/build-all.mjs && node tests/e2e/real.ts
 */
const server = await startServer();
const extension = await launch('.output/chrome-mv3');
const took = (since: number) => `${((Date.now() - since) / 1000).toFixed(1)} s`;
const say = (what: string, value: unknown) => console.log(`${what}: ${String(value)}`);
try {
  // The package has no permission for this page. It may read the box only because the person presses the button
  const page = await extension.openSite('/pages/prosemirror.html', 'Message', IDEA);
  await extension.clickToolbarButton(page);
  const panel = await extension.sidePanel();
  await panel.until((text) => text.includes(`From ${new URL(ORIGIN).hostname}`), 'the text of the box');

  let started = Date.now();
  await panel.click('Ask the questions');
  await panel.until((text) => text.includes('Skip'), 'the first question', 40_000);
  say('Questions after', took(started));
  let asked = 0;
  while (!(await panel.text()).includes('Ready when you are')) {
    asked++;
    say(`Question ${asked}`, await panel.run(() => document.querySelector('h1, h2')?.textContent));
    const before = await panel.text();
    if (asked === 1) await panel.run(() => document.querySelector<HTMLElement>('[role="radio"], [type="radio"]')?.click());
    else await panel.click('Skip');
    await panel.until((text) => text !== before, 'the next step');
    await new Promise((done) => setTimeout(done, 400));
  }

  started = Date.now();
  await panel.click('Write my prompt');
  await panel.until((text) => text.includes('Writing your prompt') && text.length > 400, 'the first words', 60_000);
  say('First words after', took(started));
  await panel.until((text) => text.includes('Insert into'), 'the whole prompt', 80_000);
  say('Whole prompt after', took(started));

  await panel.click(`Insert into ${new URL(ORIGIN).hostname}`);
  await panel.until((text) => text.includes('Inserted.'), 'the prompt in the page');
  const inserted = await page.evaluate(() => window.report.text());
  say('Characters in the page', inserted.length);
  say('It begins with', inserted.split('\n')[0]);
  await panel.click('Undo');
  await panel.until((text) => text.includes('Your text is back'), 'the old text');
  say('The old text is back', (await page.evaluate(() => window.report.text())) === IDEA);
  say('Messages sent, Enter keys, forms sent', await page.evaluate(() => [window.report.sends, window.report.enters, window.report.submits].join(', ')));
  say('Requests', await panel.run(() => performance.getEntriesByType('resource').filter((e) => (e as PerformanceResourceTiming).initiatorType === 'fetch').map((e) => e.name).join(', ')));
} finally {
  await extension.close();
  server.close();
}
