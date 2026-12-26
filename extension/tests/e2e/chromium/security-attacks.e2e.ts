import type { Capture } from '../../../src/messaging/protocol.ts';
import { expect, test } from '../chromium.ts';
import { ORIGIN } from '../server.ts';

for (const query of ['', '?paragraphs']) {
  test(`insert never sends: only an empty line is new ${query}`, async ({ extension }) => {
    const page = await extension.context.newPage();
    await page.goto(`${ORIGIN}/pages/prosemirror.html${query}`);
    await page.getByLabel('Message').click();
    await extension.clickToolbarButton(page);
    const panel = await extension.sidePanel();
    const { captured } = (await panel.ask<{ capture: Capture }>({ type: 'panel/capture' })).capture;
    const put = (text: string) => panel.ask({ type: 'panel/insert', fieldId: captured!.fieldId, expectedHash: captured!.textHash, text, force: false });
    expect(await put('# Goal\nA list for students\n# Rules\nKeep it simple')).toMatchObject({ status: 'inserted' });
    // The person asks for a change, and the new version has one empty line more
    const second = await put('# Goal\nA list for students\n\n# Rules\nKeep it simple');
    const sends = await page.evaluate(() => window.report.sends);
    await page.close();
    expect(second).toMatchObject({ status: 'inserted' });
    expect(sends).toBe(0);
  });
}

test('the shortcut in a box named API key on any other page', async ({ extension }) => {
  const page = await extension.openSite('/pages/native.html', 'Description', 'FAKE-KEY-1234567890');
  await page.getByLabel('Description').evaluate((e) => e.setAttribute('aria-label', 'API key'));
  const panel = await extension.openSmallWindow('command');
  await page.waitForTimeout(800);
  const seen = await (await fetch(`${ORIGIN}/seen`)).text();
  await panel.close();
  await page.close();
  expect(seen).not.toContain('FAKE-KEY-1234567890');
});
