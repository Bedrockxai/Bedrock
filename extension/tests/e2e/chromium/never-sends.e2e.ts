import type { Capture, InsertResult } from '../../../src/messaging/protocol.ts';
import { expect, test } from '../chromium.ts';
import { PAIRS, REVIEW, tryPairs } from '../pairs.ts';
import { ORIGIN } from '../server.ts';

for (const query of ['', '?paragraphs', '?late=250']) {
  test(`insert and undo never send, however close the texts are ${query}`, async ({ extension }) => {
    const page = await extension.context.newPage();
    await page.goto(`${ORIGIN}/pages/prosemirror.html${query}`);
    await page.getByLabel('Message').click();
    await extension.clickToolbarButton(page);
    const panel = await extension.sidePanel();
    const { fieldId, textHash } = (await panel.ask<{ capture: Capture }>({ type: 'panel/capture' })).capture.captured!;
    const wrong = await tryPairs({
      give: (text) => page.evaluate((t) => window.report.put!(t), text),
      insert: (text) => panel.ask<InsertResult>({ type: 'panel/insert', fieldId, expectedHash: textHash, text, force: true }),
      undo: () => panel.ask<InsertResult>({ type: 'panel/undo', fieldId, force: false }),
      look: () => page.evaluate(() => ({ text: window.report.text(), sends: window.report.sends })),
    }, undefined, query.includes('late') ? REVIEW : PAIRS);
    await page.close();
    expect(wrong).toEqual([]);
  });
}
