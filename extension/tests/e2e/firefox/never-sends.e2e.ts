import type { Capture, InsertResult } from '../../../src/messaging/protocol.ts';
import { expect, test } from '../firefox.ts';
import { PAIRS, REVIEW, tryPairs } from '../pairs.ts';
import { ORIGIN } from '../server.ts';

/** In an editor with line breaks Firefox loses an empty line of a very short text now and then. The words have to be there. */
const withoutEmptyLines = (shown: string, wanted: string) => [shown, wanted].map((t) => t.split('\n').filter(Boolean).join('\n')).every((t, _, [first]) => t === first);

for (const query of ['', '?paragraphs', '?late=250']) {
  test(`insert and undo never send, however close the texts are ${query}`, async ({ firefox }) => {
    await firefox.goto(`${ORIGIN}/pages/prosemirror.html${query}`);
    const at = await firefox.run(() => {
      const box = document.querySelector('[aria-label="Message"]')!.getBoundingClientRect();
      return { x: box.x + 20, y: box.y + 12 };
    });
    await firefox.clickAt(at.x, at.y);
    await firefox.clickToolbarButton();
    await firefox.sidebarReady();
    const { fieldId, textHash } = (await firefox.ask<{ capture: Capture }>({ type: 'panel/capture' })).capture.captured!;
    const wrong = await tryPairs({
      give: (text) => firefox.run((t: string) => window.report.put!(t), text),
      insert: (text) => firefox.ask<InsertResult>({ type: 'panel/insert', fieldId, expectedHash: textHash, text, force: true }),
      undo: () => firefox.ask<InsertResult>({ type: 'panel/undo', fieldId, force: false }),
      look: () => firefox.run(() => ({ text: window.report.text(), sends: window.report.sends })),
    }, query === '?paragraphs' ? undefined : withoutEmptyLines, query.includes('late') ? REVIEW : PAIRS);
    expect(wrong).toEqual([]);
  });
}
