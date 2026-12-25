import { expect, test } from '../chromium.ts';
import { axe, settled, tooTall, tooWide, wrongWay } from '../inPage.ts';
import { show, STATES } from '../states.ts';

test.describe.configure({ mode: 'parallel' });

/** The smallest and the widest side panel, large text, and a side panel of 400 pixels at 200% zoom. */
const SIZES = [
  { width: 320, height: 480, text: 'standard' },
  { width: 600, height: 1200, text: 'standard' },
  { width: 320, height: 760, text: 'large' },
  { width: 200, height: 380, text: 'standard' },
];

for (const [i, state] of STATES.entries()) {
  test(`${state.name}: fits at every size, and axe finds nothing`, async ({ extension }) => {
    const page = await extension.context.newPage();
    await page.setViewportSize({ width: 400, height: 760 });
    await show(page, extension.id, state, 5000 + i);
    expect(await page.evaluate(wrongWay), 'words that start on the wrong side').toEqual([]);
    for (const { text, ...size } of SIZES) {
      await page.setViewportSize(size);
      await page.evaluate((t) => (document.documentElement.dataset.text = t), text);
      await page.evaluate(settled);
      const where = `${size.width} pixels, ${text} text`;
      expect.soft(await page.evaluate(tooWide), `${where}: too wide`).toEqual([]);
      expect.soft(await page.evaluate(tooTall), `${where}: the whole page can move`).toBe(0);
      expect.soft(await page.evaluate(axe), `${where}: accessibility`).toEqual([]);
    }
    await page.close();
  });
}
