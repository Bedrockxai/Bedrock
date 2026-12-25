import { buttonAt, expect, inButton, noButton, onSite, test } from '../chromium.ts';
import { drawn } from '../drawn.ts';
import { over } from '../inPage.ts';

test.beforeEach(({ extension }) => extension.forget());

for (const [name, address, width] of [
  ['bolt/wide', 'https://bolt.new/', 1280],
  ['bolt/narrow', 'https://bolt.new/', 390],
  ['v0/wide', 'https://v0.app/', 1280],
  ['v0/narrow', 'https://v0.app/', 390],
] as const) {
  test(`${name}, as recorded: the button stands in the site’s row and covers nothing of the site`, async ({ extension }) => {
    // The real address, answered with the drawing. Nothing goes to the site
    await extension.context.route(`${address}**`, (route) => route.fulfill({ contentType: 'text/html', body: drawn(name) }));
    const page = await extension.context.newPage();
    await page.setViewportSize({ width, height: 800 });
    await page.goto(address);
    const at = await buttonAt(page);
    expect(await page.evaluate(over, 'bedrock-button')).toEqual([]);
    const card = (await page.locator('[data-card]').boundingBox())!;
    expect(at.x > card.x && at.x + 32 < card.x + card.width && at.y > card.y && at.y + 32 < card.y + card.height).toBe(true);
    await page.close();
    await extension.context.unroute(`${address}**`);
  });
}

test('the page changes: the button goes along, goes away and comes back', async ({ extension }) => {
  const page = await onSite(extension, 'prosemirror.html', 'one');
  const start = await buttonAt(page);
  const form = () => page.locator('form').boundingBox();
  const before = (await form())!;

  // The box grows with the text, and the button stays in its row
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('line');
  }
  const after = (await form())!;
  expect(after.height).toBeGreaterThan(before.height + 40);
  await expect.poll(async () => (await buttonAt(page)).y - start.y).toBeCloseTo(after.y + after.height - before.y - before.height, 0);
  expect(await page.evaluate(over, 'bedrock-button')).toEqual([]);

  // The site builds its box again
  await page.evaluate(() => {
    const form = document.querySelector('form')!;
    const next = form.cloneNode(true) as HTMLElement;
    form.remove();
    setTimeout(() => document.querySelector('main')!.append(next), 300);
  });
  await noButton(page);
  await buttonAt(page);
  expect(await page.evaluate(over, 'bedrock-button')).toEqual([]);

  // A menu of the site over the row, and away again
  await page.evaluate(() => {
    const r = document.querySelector('form')!.getBoundingClientRect();
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    menu.style.cssText = `position:fixed; left:${r.right - 200}px; top:${r.bottom - 160}px; width:220px; height:200px; z-index:10; background:#333`;
    document.body.append(menu);
  });
  await noButton(page);
  await page.evaluate(() => document.querySelector('[role="menu"]')!.remove());
  await buttonAt(page);

  // Too narrow for a button, and wide again
  await page.setViewportSize({ width: 300, height: 700 });
  await noButton(page);
  await page.setViewportSize({ width: 900, height: 700 });
  await buttonAt(page);

  // Something of the site has cleared it away
  await page.evaluate(() => document.querySelector('bedrock-button')!.remove());
  await buttonAt(page);
  await page.close();
});

test('a site that allows nothing of others: the button looks the same', async ({ extension }) => {
  const page = await onSite(extension, 'v0/wide?strict');
  const look = await inButton(page, (b) => {
    const { backgroundColor, color, width, height, borderRadius } = getComputedStyle(b);
    return { backgroundColor, color, width, height, borderRadius };
  });
  expect(look).toEqual({ backgroundColor: 'rgb(17, 23, 25)', color: 'rgb(135, 215, 182)', width: '32px', height: '32px', borderRadius: '9px' });
  await page.close();
});
