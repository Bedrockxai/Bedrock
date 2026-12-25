import { PLANTS, WRITTEN } from '../api.ts';
import { buttonAt, expect, inButton, launch, noButton, onSite, pressButton, test } from '../chromium.ts';
import { drawn } from '../drawn.ts';

test.beforeEach(({ extension }) => extension.forget());

const text = () => window.report.text();
const sent = () => [window.report.sends, window.report.enters, window.report.submits];
const QUESTION = 'Where do you want to use this plant app?';

test('one press: the panel opens with the line, knows the site, and asks', async ({ extension }) => {
  await extension.context.route('https://bolt.new/**', (route) => route.fulfill({ contentType: 'text/html', body: drawn('bolt/wide') }));
  const page = await extension.context.newPage();
  await page.goto('https://bolt.new/');
  await page.locator('[data-field]').click();
  await page.keyboard.type(PLANTS);
  await pressButton(page);
  const panel = await extension.sidePanel();
  const said = await panel.until((t) => t.includes(QUESTION), 'the first question');
  expect(said).toContain(PLANTS);
  for (let i = 0; i < 4; i++) {
    await panel.until((t) => t.includes(`${i + 1}/4`), `question ${i + 1}`);
    await panel.click('Skip');
  }
  await panel.click('Write my prompt');
  await panel.until((t) => t.includes('Insert into Bolt'), 'the name of the site');
  await page.close();
  await extension.context.unroute('https://bolt.new/**');
});

test('from the lazy line to the prompt in the box, and back: the button turns meanwhile, and nothing is sent', async ({ extension }) => {
  const page = await onSite(extension, 'prosemirror.html', `${PLANTS} [slow]`);
  const busy = () => inButton(page, (b) => b.getAttribute('aria-busy') === 'true');
  await pressButton(page);
  const panel = await extension.sidePanel();
  for (let i = 0; i < 4; i++) {
    await panel.until((t) => t.includes(`${i + 1}/4`), `question ${i + 1}`);
    await panel.click('Skip');
  }
  expect(await busy()).toBe(false);
  await panel.click('Write my prompt');
  await expect.poll(busy).toBe(true);
  await panel.click('Insert into v0');
  await panel.until((t) => t.includes('Inserted.'), 'the word that it is in the page');
  expect(await busy()).toBe(false);
  expect(await page.evaluate(text)).toBe(WRITTEN);
  await panel.click('Undo');
  await panel.until((t) => t.includes('Your text is back'), 'the word that the text is back');
  expect(await page.evaluate(text)).toBe(`${PLANTS} [slow]`);
  expect(await page.evaluate(sent)).toEqual([0, 0, 0]);
  await page.close();
});

test('an empty box: the panel opens at the start, with the cursor in it', async ({ extension }) => {
  const page = await onSite(extension, 'prosemirror.html');
  await pressButton(page);
  const panel = await extension.sidePanel();
  await panel.until((t) => t.includes('Coding Agent'), 'the start');
  await expect.poll(() => panel.run(() => document.activeElement?.getAttribute('aria-label'))).toBe('What do you want to build?');
  await page.close();
});

test('while the person types, the button takes nothing: no key, no focus, no word', async ({ extension }) => {
  const page = await onSite(extension, 'prosemirror.html');
  // Everything our script in the page says or works out from now on
  await extension.asContentScript(page, async () => {
    const all: string[] = [];
    const { chrome } = globalThis as unknown as { chrome: { runtime: { sendMessage(m: { type: string }): Promise<unknown> } } };
    const send = chrome.runtime.sendMessage.bind(chrome.runtime);
    chrome.runtime.sendMessage = (m) => (all.push(m.type), send(m));
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    crypto.subtle.digest = (a, b) => (all.push('hash'), digest(a, b));
    Object.assign(globalThis, { all });
  });
  const said = () => extension.asContentScript(page, async () => (globalThis as unknown as { all: string[] }).all);
  const isFull = () => inButton(page, (b) => b.classList.contains('full'));
  await page.getByRole('textbox').click();
  expect(await isFull()).toBe(false);
  await page.keyboard.type(PLANTS, { delay: 15 });
  expect(await page.evaluate(text)).toBe(PLANTS);
  expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Message');
  await expect.poll(isFull).toBe(true);
  expect(await said()).toEqual([]);
  expect(await extension.stored()).not.toContain('plant');
  // The press leaves the cursor where it is, too
  await pressButton(page);
  await expect.poll(said).toEqual(['hash', 'content/open']);
  expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Message');
  await page.close();
});

test('a script in the page cannot press the button, look into it or open anything', async ({ extension }) => {
  const page = await onSite(extension, 'prosemirror.html', PLANTS);
  const { x, y } = await buttonAt(page);
  const seen = await page.evaluate(([left, top]) => {
    const host = document.querySelector<HTMLElement>('bedrock-button')!;
    const at = document.elementFromPoint(left + 16, top + 16) as HTMLElement;
    for (const target of [host, at]) {
      target.click();
      for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'contextmenu']) target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, composed: true, clientX: left + 16, clientY: top + 16 }));
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }));
    }
    return { same: at === host, inside: host.shadowRoot, children: host.childNodes.length };
  }, [x, y] as const);
  expect(seen).toEqual({ same: true, inside: null, children: 0 });
  await page.waitForTimeout(700);
  expect(await extension.sidePanelOpen()).toBe(false);
  await page.close();
});

test('Hide on this site: gone at once and after loading again, and back from the settings', async ({ extension }) => {
  const page = await onSite(extension, 'prosemirror.html', PLANTS);
  await pressButton(page, 'right');
  const { x, y } = await buttonAt(page);
  // The menu opens above the button, at its right edge. It is part of the button, so the page sees one element
  expect(await page.evaluate(([a, b]) => document.elementFromPoint(a, b)?.tagName, [x - 20, y - 30] as const)).toBe('BEDROCK-BUTTON');
  await page.mouse.click(x - 20, y - 30);
  await noButton(page);
  await page.reload();
  await page.waitForTimeout(700);
  await noButton(page);

  const settings = await extension.context.newPage();
  await settings.goto(`chrome-extension://${extension.id}/options.html`);
  const toggle = settings.getByRole('switch', { name: 'v0' });
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
  await settings.close();
  // Without loading the page again
  await page.bringToFront();
  await buttonAt(page);
  await page.close();
});

test('a page that loads while the extension is being installed gets the script twice, and still has one button that works', async ({ extension }) => {
  const page = await onSite(extension, 'prosemirror.html', PLANTS);
  await buttonAt(page);
  await page.evaluate(() => document.querySelector('bedrock-button')!.toggleAttribute('data-first'));
  await (await extension.worker()).evaluate(async () => {
    const { chrome } = globalThis as unknown as { chrome: { tabs: { query(q: object): Promise<{ id: number }[]> }; scripting: { executeScript(o: object): Promise<unknown> } } };
    const [tab] = await chrome.tabs.query({ active: true, windowType: 'normal' });
    await chrome.scripting.executeScript({ target: { tabId: tab!.id }, files: ['/content-scripts/sites.js'] });
  });
  // The first one is gone, only the second is there
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('bedrock-button')].map((e) => e.hasAttribute('data-first')))).toEqual([false]);
  await pressButton(page);
  await (await extension.sidePanel()).until((t) => t.includes(QUESTION), 'the first question');
  await page.close();
});

test('after an update, an open page has one button that works. When the extension is removed, it goes without a word', async () => {
  test.setTimeout(90_000);
  const extension = await launch();
  try {
    const page = await onSite(extension, 'prosemirror.html', PLANTS);
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
    const buttons = () => page.evaluate(() => document.querySelectorAll('bedrock-button').length);
    await extension.update();
    // The old button goes with its script, the new one comes with the new script
    await page.waitForTimeout(1500);
    expect(await buttons()).toBe(1);
    await pressButton(page);
    await (await extension.sidePanel()).until((t) => t.includes(QUESTION), 'the first question');

    await extension.uninstall();
    const { x, y } = await buttonAt(page);
    await page.mouse.click(x + 16, y + 16);
    await expect.poll(buttons).toBe(0);
    expect(problems).toEqual([]);
    await page.close();
  } finally {
    await extension.close();
  }
});
