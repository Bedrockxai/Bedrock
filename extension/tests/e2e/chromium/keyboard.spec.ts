import { expect, test } from '../chromium.ts';
import { controls, ring, settled } from '../inPage.ts';
import { show, STATES } from '../states.ts';

test.describe.configure({ mode: 'parallel' });

for (const [i, state] of STATES.entries()) {
  test(`${state.name}: Tab reaches everything in the order of the page, one can see where one is, and nothing is too small`, async ({ extension }) => {
    const page = await extension.context.newPage();
    await page.setViewportSize({ width: 400, height: 760 });
    await show(page, extension.id, state, 7000 + i);
    await page.evaluate(settled);
    const { names, small } = await page.evaluate(controls);
    expect(names.length).toBeGreaterThan(0);
    expect.soft(small, 'too small to press').toEqual([]);
    await page.evaluate(() => document.querySelector<HTMLElement>('[data-n="0"]')?.focus());
    const wrong: string[] = [];
    const walk = async (key: string) => {
      const order: string[] = [];
      for (let n = 0; n < names.length; n++) {
        // The first one is there already, and any key makes the browser show the ring
        await page.keyboard.press(n ? key : 'Shift');
        await page.evaluate(settled);
        const seen = await page.evaluate(ring);
        order.push(names[seen.at] ?? `nothing (${seen.at})`);
        wrong.push(...seen.wrong.map((w) => `${names[seen.at]}, with ${key}: ${w}`));
      }
      return order;
    };
    expect.soft(await walk('Tab')).toEqual(names);
    expect.soft(await walk('Shift+Tab')).toEqual([...names].reverse());
    expect.soft(wrong).toEqual([]);
    await page.close();
  });
}
