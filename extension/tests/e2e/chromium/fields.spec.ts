import type { Capture, InsertResult } from '../../../src/messaging/protocol.ts';
import { expect, test } from '../chromium.ts';
import { ORIGIN } from '../server.ts';

/** Clicks into a box, types, presses the toolbar button and returns what the panel gets. */
test.describe('an ordinary page', () => {
  const capture = async (extension: Parameters<Parameters<typeof test>[2]>[0]['extension'], label: string | null, typed: string) => {
    const page = await extension.context.newPage();
    await page.goto(`${ORIGIN}/pages/native.html`);
    if (label) {
      await page.getByLabel(label, { exact: true }).click();
      await page.keyboard.type(typed);
    }
    return page;
  };
  const read = async (extension: Parameters<Parameters<typeof test>[2]>[0]['extension'], page: Awaited<ReturnType<typeof capture>>) => {
    await extension.clickToolbarButton(page);
    const panel = await extension.sidePanel();
    return { panel, capture: (await panel.ask<{ capture: Capture }>({ type: 'panel/capture' })).capture };
  };

  for (const label of ['Password', 'Email', 'Card number', 'Code']) {
    test(`${label}: never read`, async ({ extension }) => {
      const page = await capture(extension, label, label === 'Email' ? 'me@example.org' : '4242424242424242');
      const { capture: got } = await read(extension, page);
      expect(got).toMatchObject({ captured: null, blocked: false });
      expect(JSON.stringify(got)).not.toMatch(/4242|example\.org/);
      await page.close();
    });
  }

  test('one line: read, but only copy is offered', async ({ extension }) => {
    const page = await capture(extension, 'Title', 'a plant app');
    const { panel, capture: got } = await read(extension, page);
    expect(got.captured).toMatchObject({ text: 'a plant app', canInsert: false, site: 'generic', siteName: '127.0.0.1' });
    const { fieldId, textHash } = got.captured!;
    expect(await panel.ask<InsertResult>({ type: 'panel/insert', fieldId, expectedHash: textHash, text: 'two\nlines', force: false })).toEqual({ status: 'failed', reason: 'single line' });
    await expect(page.getByLabel('Title')).toHaveValue('a plant app');
    await page.close();
  });

  test('nothing focused: the box used last, otherwise the largest one', async ({ extension }) => {
    const page = await capture(extension, null, '');
    await page.getByLabel('Description').fill('big');
    await page.getByLabel('Note').fill('small');
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    const first = await read(extension, page);
    expect(first.capture.captured?.text).toBe('big');

    await page.getByLabel('Note').click();
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    const second = await first.panel.ask<{ capture: Capture }>({ type: 'panel/capture' });
    expect(second.capture.captured?.text).toBe('small');
    await page.close();
  });

  test('a page without a box opens the panel without a text', async ({ extension }) => {
    const page = await extension.context.newPage();
    await page.goto(`${ORIGIN}/plain`);
    const { capture: got } = await read(extension, page);
    expect(got).toMatchObject({ captured: null, blocked: false });
    await page.close();
  });
});
