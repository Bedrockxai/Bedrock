import { readFileSync } from 'node:fs';
import type { Finding } from '../../../src/check/finding.ts';
import { expect, launch, test as base } from '../chromium.ts';
import { ORIGIN } from '../server.ts';

const test = base.extend<object, { extension: Awaited<ReturnType<typeof launch>> }>({
  extension: [
    // eslint-disable-next-line no-empty-pattern -- Playwright wants the first argument written like this
    async ({}, use) => {
      const extension = await launch(undefined, { realWindows: true });
      await use(extension);
      await extension.close();
    },
    { scope: 'worker', timeout: 150_000 },
  ],
});

/** The page with which a person tries real sites (docs/TEST_MATRIX.md), tried itself on the test pages. */
test('the check goes through the open pages, leaves them as they were, and its report has no word of theirs', async ({ extension }) => {
  test.setTimeout(120_000);
  const { context } = extension;
  const good = await context.newPage();
  await good.goto(`${ORIGIN}/site/prosemirror.html`);
  const busy = await context.newPage();
  await busy.goto(`${ORIGIN}/site/lexical.html`);
  await busy.getByRole('textbox').click();
  await busy.keyboard.type('my own words');
  const check = await context.newPage();
  await check.goto(`chrome-extension://${extension.id}/check.html`);
  await expect(check.getByRole('button', { name: /^v0/ })).toContainText('2 open');
  const size = await good.evaluate(() => [innerWidth, innerHeight]);

  await check.getByRole('button', { name: '2. Check the open pages' }).click();
  await expect(check.getByRole('button', { name: '3. Save the report' })).toBeVisible({ timeout: 90_000 });
  const found = (await check.locator('section').last().innerText()).split('\n').filter(Boolean);
  const narrowly = found[3]?.match(/\d+/g)?.at(-1);
  const place = (width: unknown) => `v0: an old chat or project, ${width} pixels wide`;
  expect(found).toEqual(['What was found', place(size[0]), 'Everything works.', place(narrowly), 'Everything works.', ...[size[0], narrowly].flatMap((width) => [place(width), 'There is text in the message box. Empty the box and check again.'])]);

  // Nothing was sent, the box is empty again, and so is the other one untouched
  expect(await good.evaluate(() => [window.report.text(), window.report.sends, window.report.enters, window.report.submits])).toEqual(['', 0, 0, 0]);
  expect(await busy.evaluate(() => window.report.text())).toBe('my own words');
  await expect.poll(() => good.evaluate(() => [innerWidth, innerHeight])).toEqual(size);

  const saving = check.waitForEvent('download');
  await check.getByRole('button', { name: '3. Save the report' }).click();
  const file = await saving;
  expect(file.suggestedFilename()).toMatch(/^bedrock-check-chrome-\d+-\d{4}-\d\d-\d\d\.json$/);
  const text = readFileSync(await file.path(), 'utf8');
  expect(text).not.toMatch(/my own words|127\.0\.0\.1|plant needs water/);
  const { findings } = JSON.parse(text) as { findings: Finding[] };
  expect(findings.map((f) => f.outcome)).toEqual(['checked', 'checked', 'not empty', 'not empty']);
  const [wide, narrow] = findings;
  expect(narrow!.window[0]).toBeLessThan(wide!.window[0]);
});
