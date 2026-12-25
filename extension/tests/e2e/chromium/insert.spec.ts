import type { Capture, InsertResult } from '../../../src/messaging/protocol.ts';
import { expect, test, type SidePanel } from '../chromium.ts';
import { asModel, EDITORS, IDEA, PROMPT } from '../samples.ts';
import { ORIGIN } from '../server.ts';

const ready = async (panel: SidePanel) => (await panel.ask<{ capture: Capture }>({ type: 'panel/ready' })).capture;
const text = () => window.report.text();
const sent = () => [window.report.sends, window.report.enters, window.report.submits];

for (const editor of EDITORS) {
  test(`${editor}: a long prompt goes in unchanged, comes out again, and is never sent`, async ({ extension }) => {
    const page = await extension.context.newPage();
    await page.goto(`${ORIGIN}/pages/${editor}.html`);
    await page.getByLabel('Message').click();
    await page.keyboard.type(IDEA);
    expect(await page.evaluate(text)).toBe(IDEA);

    await extension.clickToolbarButton(page);
    const panel = await extension.sidePanel();
    const { captured } = await ready(panel);
    expect(captured).toMatchObject({ text: IDEA, length: IDEA.length, canInsert: true });
    const { fieldId, textHash } = captured!;

    expect(await panel.ask({ type: 'panel/insert', fieldId, expectedHash: textHash, text: PROMPT, force: false })).toMatchObject({ status: 'inserted' });
    expect(await page.evaluate(text)).toBe(asModel(editor, PROMPT));
    const again = await panel.ask<{ capture: Capture }>({ type: 'panel/capture' });
    expect(again.capture.captured?.text).toBe(PROMPT);

    expect(await panel.ask({ type: 'panel/undo', fieldId, force: false })).toMatchObject({ status: 'inserted' });
    expect(await page.evaluate(text)).toBe(IDEA);
    expect(await page.evaluate(sent)).toEqual([0, 0, 0]);
    await page.close();
  });

  test(`${editor}: text that changed is only replaced when the person says so, and undo works from an empty box`, async ({ extension }) => {
    const page = await extension.context.newPage();
    await page.goto(`${ORIGIN}/pages/${editor}.html`);
    await page.getByLabel('Message').click();
    await extension.clickToolbarButton(page);
    const panel = await extension.sidePanel();
    const { captured } = await ready(panel);
    expect(captured).toMatchObject({ text: '', length: 0 });
    const { fieldId, textHash } = captured!;
    const insert = (force: boolean) => panel.ask<InsertResult>({ type: 'panel/insert', fieldId, expectedHash: textHash, text: 'line one\nline two', force });
    const undo = (force: boolean) => panel.ask<InsertResult>({ type: 'panel/undo', fieldId, force });

    // Empty box, insert, undo: empty again
    expect(await insert(false)).toMatchObject({ status: 'inserted' });
    expect(await undo(false)).toMatchObject({ status: 'inserted' });
    expect(await page.evaluate(text)).toBe('');
    expect(await undo(false)).toEqual({ status: 'missing' });

    // Typed meanwhile
    await page.getByLabel('Message').click();
    await page.keyboard.type('mine');
    expect(await insert(false)).toEqual({ status: 'changed' });
    expect(await page.evaluate(text)).toBe('mine');
    expect(await insert(true)).toMatchObject({ status: 'inserted' });
    expect(await page.evaluate(text)).toBe(asModel(editor, 'line one\nline two'));

    // Typed after the insert
    await page.getByLabel('Message').click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('!');
    expect(await undo(false)).toEqual({ status: 'changed' });
    expect(await undo(true)).toMatchObject({ status: 'inserted' });
    expect(await page.evaluate(text)).toBe('mine');
    expect(await page.evaluate(sent)).toEqual([0, 0, 0]);

    await page.close();
    expect(await insert(true)).toEqual({ status: 'missing' });
  });
}
