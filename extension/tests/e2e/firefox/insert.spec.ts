import type { Capture, InsertResult } from '../../../src/messaging/protocol.ts';
import { expect, test, type Firefox } from '../firefox.ts';
import { asModel, EDITORS, IDEA, PROMPT } from '../samples.ts';
import { ORIGIN } from '../server.ts';

/** Clicks into the box of the page. */
async function enter(firefox: Firefox) {
  const at = await firefox.run(() => {
    const box = document.querySelector('[aria-label="Message"]')!.getBoundingClientRect();
    return { x: box.x + 20, y: box.y + 12 };
  });
  await firefox.clickAt(at.x, at.y);
}
const text = () => window.report.text();
const sent = () => [window.report.sends, window.report.enters, window.report.submits];

for (const editor of EDITORS) {
  test(`${editor}: a long prompt goes in unchanged, comes out again, and is never sent`, async ({ firefox }) => {
    await firefox.goto(`${ORIGIN}/pages/${editor}.html`);
    const page = await firefox.current();
    await enter(firefox);
    await firefox.type(IDEA);
    expect(await firefox.run(text)).toBe(IDEA);
    await firefox.clickToolbarButton();

    // The sidebar cannot be reached by a test, so another page of the extension speaks for it. The page is then in the
    // background, the same as on a phone, where the panel is a tab of its own.
    await firefox.openExtensionPage('/window.html');
    const panel = await firefox.current();
    const { captured } = (await firefox.ask<{ capture: Capture }>({ type: 'panel/ready' })).capture;
    expect(captured).toMatchObject({ text: IDEA, canInsert: true });
    const { fieldId, textHash } = captured!;

    const started = Date.now();
    expect(await firefox.ask({ type: 'panel/insert', fieldId, expectedHash: textHash, text: PROMPT, force: false })).toMatchObject({ status: 'inserted' });
    expect(Date.now() - started).toBeLessThan(1500);
    await firefox.switchTo(page);
    expect(await firefox.run(text)).toBe(asModel(editor, PROMPT));

    await firefox.switchTo(panel);
    expect(await firefox.ask({ type: 'panel/undo', fieldId, force: false })).toMatchObject({ status: 'inserted' });
    await firefox.switchTo(page);
    expect(await firefox.run(text)).toBe(IDEA);

    // From an empty box and back to it
    await firefox.goto(`${ORIGIN}/pages/${editor}.html`);
    await enter(firefox);
    await firefox.clickToolbarButton();
    await firefox.switchTo(panel);
    const empty = (await firefox.ask<{ capture: Capture }>({ type: 'panel/ready' })).capture.captured!;
    expect(empty.text).toBe('');
    const insert = (force: boolean) => firefox.ask<InsertResult>({ type: 'panel/insert', fieldId: empty.fieldId, expectedHash: empty.textHash, text: 'line one\nline two', force });
    expect(await insert(false)).toMatchObject({ status: 'inserted' });
    expect(await firefox.ask({ type: 'panel/undo', fieldId: empty.fieldId, force: false })).toMatchObject({ status: 'inserted' });
    await firefox.switchTo(page);
    expect(await firefox.run(text)).toBe('');

    // Typed meanwhile
    await enter(firefox);
    await firefox.type('mine');
    await firefox.switchTo(panel);
    expect(await insert(false)).toEqual({ status: 'changed' });
    expect(await insert(true)).toMatchObject({ status: 'inserted' });
    await firefox.closeTab();
    await firefox.switchTo(page);
    expect(await firefox.run(text)).toBe(asModel(editor, 'line one\nline two'));
    expect(await firefox.run(sent)).toEqual([0, 0, 0]);
  });
}
