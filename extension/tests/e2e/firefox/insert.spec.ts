import type { Capture, InsertResult } from '../../../src/messaging/protocol.ts';
import { WRITTEN } from '../api.ts';
import { expect, test, type Firefox } from '../firefox.ts';
import { asModel, EDITORS, IDEA, pageOf, PROMPT } from '../samples.ts';
import { ORIGIN } from '../server.ts';

/** Clicks into the box of the page. */
async function enter(firefox: Firefox) {
  const at = await firefox.run(() => {
    const box = document.querySelector('[aria-label="Message"]')!.getBoundingClientRect();
    return { x: box.x + 20, y: box.y + 12 };
  });
  await firefox.clickAt(at.x, at.y);
}
/** Presses the toolbar button, and asks from the sidebar what is in the box. */
async function read(firefox: Firefox) {
  await firefox.clickToolbarButton();
  await firefox.sidebarReady();
  const { captured } = (await firefox.ask<{ capture: Capture }>({ type: 'panel/capture' })).capture;
  if (!captured) throw new Error('No box was found');
  return captured;
}
const text = () => window.report.text();
const lines = (of: string) => of.split('\n').filter((line) => line.trim());
const sent = () => [window.report.sends, window.report.enters, window.report.submits];

for (const editor of EDITORS) {
  test(`${editor}: a long prompt goes in unchanged, comes out again, and is never sent`, async ({ firefox }) => {
    await firefox.goto(ORIGIN + pageOf(editor));
    const page = await firefox.current();
    await enter(firefox);
    await firefox.type(IDEA);
    expect(await firefox.run(text)).toBe(IDEA);
    const box = await read(firefox);
    expect(box).toMatchObject({ text: IDEA, canInsert: true });

    // From another tab, so the page is in the background. That is how it works on a phone, where the panel is a tab
    await firefox.openExtensionPage('/options.html');
    const panel = await firefox.current();
    const took: number[] = [];
    for (const round of [1, 2]) {
      const started = Date.now();
      expect(await firefox.ask({ type: 'panel/insert', fieldId: box.fieldId, expectedHash: box.textHash, text: PROMPT, force: false }, 'tab')).toMatchObject({ status: 'inserted' });
      took.push(Date.now() - started);
      if (round === 1) {
        await firefox.switchTo(page);
        expect(await firefox.run(text)).toBe(asModel(editor, PROMPT));
        await firefox.switchTo(panel);
      }
      expect(await firefox.ask({ type: 'panel/undo', fieldId: box.fieldId, force: false }, 'tab')).toMatchObject({ status: 'inserted' });
    }
    // Timers run once a second in a tab that is not in front, so two of them would be noticed here. The better of two
    // rounds counts, because this computer can be busy with other things
    expect(Math.min(...took)).toBeLessThan(2500);
    await firefox.closeTab();
    await firefox.switchTo(page);
    expect(await firefox.run(text)).toBe(IDEA);
    expect(await firefox.run(sent)).toEqual([0, 0, 0]);
  });

  test(`${editor}: text that changed is only replaced when the person says so, and undo works from an empty box`, async ({ firefox }) => {
    await firefox.goto(ORIGIN + pageOf(editor));
    await enter(firefox);
    const box = await read(firefox);
    expect(box.text).toBe('');
    const insert = (force: boolean) => firefox.ask<InsertResult>({ type: 'panel/insert', fieldId: box.fieldId, expectedHash: box.textHash, text: 'line one\nline two', force });
    expect(await insert(false)).toMatchObject({ status: 'inserted' });
    expect(await firefox.ask({ type: 'panel/undo', fieldId: box.fieldId, force: false })).toMatchObject({ status: 'inserted' });
    expect(await firefox.run(text)).toBe('');

    // Typed meanwhile
    await enter(firefox);
    await firefox.type('mine');
    expect(await insert(false)).toEqual({ status: 'changed' });
    expect(await firefox.run(text)).toBe('mine');
    expect(await insert(true)).toMatchObject({ status: 'inserted' });
    expect(await firefox.run(text)).toBe(asModel(editor, 'line one\nline two'));
    expect(await firefox.run(sent)).toEqual([0, 0, 0]);
  });
}

// On v0 the prompt once went behind the person's line instead of over it, and the extension gave up (2026-12-25)
test('a busy browser: the prompt goes in although the editor hears late what is selected', async ({ firefox }) => {
  await firefox.goto(`${ORIGIN}/pages/prosemirror.html?paragraphs&late=250`);
  await enter(firefox);
  await firefox.type(IDEA);
  const box = await read(firefox);
  expect(await firefox.ask({ type: 'panel/insert', fieldId: box.fieldId, expectedHash: box.textHash, text: WRITTEN, force: false })).toMatchObject({ status: 'inserted' });
  expect(lines(await firefox.run(text))).toEqual(lines(WRITTEN));
  expect(await firefox.ask({ type: 'panel/undo', fieldId: box.fieldId, force: false })).toMatchObject({ status: 'inserted' });
  expect(await firefox.run(text)).toBe(IDEA);
  expect(await firefox.run(sent)).toEqual([0, 0, 0]);
});
