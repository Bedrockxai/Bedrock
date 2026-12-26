import { PERSON } from '../account.ts';
import type { Seen } from '../api.ts';
import { expect, test, type Firefox } from '../firefox.ts';
import { ORIGIN } from '../server.ts';

/** The middle of the button with this name, in the page of this tab. */
const button = (firefox: Firefox, name: string) =>
  firefox.run((wanted: string) => {
    const box = [...document.querySelectorAll('button')].find((b) => b.innerText === wanted)!.getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }, name);

const stored = async (firefox: Firefox) =>
  JSON.parse(
    await firefox.inSidebar(async () => {
      const { browser } = globalThis as unknown as { browser: { storage: Record<'local' | 'session', { get(): Promise<object> }> } };
      return JSON.stringify({ ...(await browser.storage.local.get()), ...(await browser.storage.session.get()) });
    }),
  ) as Record<string, unknown>;

test('signing in over the website: the questions come by themselves, and a page learns nothing', async ({ firefox }) => {
  const idea = `plants for Sam ${Date.now()} [account]`;
  await firefox.forget();
  await firefox.goto(`${ORIGIN}/pages/prosemirror.html`);
  const page = await firefox.current();
  await firefox.run(() => document.querySelector<HTMLElement>('[aria-label="Message"]')?.focus());
  await firefox.type(idea);
  await firefox.press('Alt+w');
  await firefox.until(() => firefox.inSidebar(() => document.querySelector('textarea')?.value.startsWith('plants for Sam') ?? false), 'the idea in the sidebar');
  await firefox.inSidebar(() => document.querySelector<HTMLElement>('[aria-label="Ask the questions"]')?.click());
  await firefox.until(async () => (await firefox.sidebarText()).includes('Sign in to keep going. Your idea is saved.'), 'the sign-in screen');

  const before = await firefox.handles();
  await firefox.inSidebar(() => [...document.querySelectorAll('button')].find((b) => b.innerText === 'Continue with Bedrock')?.click());
  await firefox.until(async () => (await firefox.handles()).length > before.length, 'the page of the website');
  await firefox.switchTo((await firefox.handles()).find((h) => !before.includes(h))!);
  await firefox.until(() => firefox.run(() => document.readyState === 'complete' && location.pathname === '/extension/connect'), 'the connect page');
  const { x, y } = await button(firefox, 'Connect');
  await firefox.clickAt(x, y);
  await firefox.until(async () => (await firefox.run(() => document.querySelector('[role="status"]')!.textContent)) === 'Connected. You can close this tab.', 'the answer of the extension');
  await firefox.until(async () => (await firefox.sidebarText()).includes('Where do you want to use this plant app?'), 'the first question');

  const kept = await stored(firefox);
  expect(kept['local.account']).toMatchObject(PERSON);
  expect(kept).toHaveProperty(['local.refresh']);
  expect(kept).toHaveProperty(['session.token']);
  expect(kept).not.toHaveProperty(['session.connect']);
  const seen = (await (await fetch(`${ORIGIN}/seen`)).json()) as Seen[];
  expect(seen.filter((s) => s.query === '?action=extension-exchange').map((s) => s.body.browser)).toContain('firefox');

  await firefox.closeTab();
  await firefox.switchTo(page);
  // storage.local is not asked about here: Firefox has no way of closing it to our own script (docs/ADR-001-sign-in.md)
  const tries = await firefox.asContentScript(async () => {
    const { browser } = globalThis as unknown as { browser: { runtime: { sendMessage(m: object): Promise<unknown> }; storage: { session: { get(): Promise<object> } } } };
    return {
      token: await browser.runtime.sendMessage({ type: 'panel/getToken', requestId: crypto.randomUUID() }),
      session: await Promise.resolve().then(() => browser.storage.session.get()).then(Object.keys, () => 'not allowed'),
    };
  });
  expect(tries).toEqual({ token: { ok: false, code: 'REFUSED' }, session: 'not allowed' });
});
