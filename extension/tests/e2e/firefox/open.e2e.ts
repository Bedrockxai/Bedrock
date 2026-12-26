import { PLANTS } from '../api.ts';
import { expect, test, type Firefox } from '../firefox.ts';
import { ORIGIN } from '../server.ts';

/** An ordinary page with this text in its large box, the cursor in it, and the sidebar closed. */
async function prepare(firefox: Firefox, text: string) {
  await firefox.forget();
  await firefox.goto(`${ORIGIN}/pages/native.html`);
  const at = await firefox.run(() => {
    const box = document.querySelector('#big')!.getBoundingClientRect();
    return { x: box.x + 20, y: box.y + 12 };
  });
  await firefox.clickAt(at.x, at.y);
  await firefox.type(text);
  expect(await firefox.sidebarOpen()).toBe(false);
  return at;
}

/** The sidebar shows the first question about this text. */
async function expectQuestions(firefox: Firefox, text: string) {
  await firefox.until(async () => (await firefox.sidebarText()).includes('Where do you want to use this plant app?'), 'the first question');
  expect(await firefox.sidebarText()).toContain(text);
}

test('the toolbar button opens the sidebar with the text of the box, and asks nothing by itself', async ({ firefox }) => {
  await prepare(firefox, PLANTS);
  await firefox.clickToolbarButton();
  await firefox.until(async () => (await firefox.sidebarText()).includes('From 127.0.0.1'), 'where the text is from');
  expect(await firefox.inSidebar(() => document.querySelector('textarea')?.value)).toBe(PLANTS);
});

const inBox = (firefox: Firefox) => firefox.inSidebar(() => document.querySelector('textarea')?.value);
const seen = async () => (await fetch(`${ORIGIN}/seen`)).text();

test('Alt+W opens the sidebar with the text of the box, and nothing is sent before the person says so', async ({ firefox }) => {
  const idea = `${PLANTS} ${Date.now()}`;
  await prepare(firefox, idea);
  await firefox.press('Alt+w');
  await firefox.sidebarReady();
  await expect.poll(() => inBox(firefox)).toBe(idea);
  await new Promise((done) => setTimeout(done, 800));
  expect(await seen()).not.toContain(idea);
  await firefox.inSidebar(() => document.querySelector<HTMLElement>('[aria-label="Ask the questions"]')?.click());
  await expectQuestions(firefox, idea);
});

test('Alt+W when the person is in no box: the sidebar is empty and nothing is sent', async ({ firefox }) => {
  const idea = `half a mail ${Date.now()}`;
  await prepare(firefox, idea);
  await firefox.run(() => (document.activeElement as HTMLElement).blur());
  await firefox.press('Alt+w');
  await firefox.sidebarReady();
  await new Promise((done) => setTimeout(done, 800));
  expect(await inBox(firefox)).toBe('');
  expect(await seen()).not.toContain(idea);
});

test('the menu line on a box for a secret: the sidebar is empty and nothing is sent', async ({ firefox }) => {
  const key = `FAKE-KEY-${Date.now()}`;
  const at = await prepare(firefox, key);
  await firefox.run(() => document.querySelector('#big')!.setAttribute('aria-label', 'API key'));
  await firefox.chooseFromMenu(at.x, at.y);
  await firefox.sidebarReady();
  await new Promise((done) => setTimeout(done, 800));
  expect(await inBox(firefox)).toBe('');
  expect(await seen()).not.toContain(key);
});

test('the line in the right-click menu opens the sidebar and asks about the text of the box', async ({ firefox }) => {
  const at = await prepare(firefox, PLANTS);
  await firefox.chooseFromMenu(at.x, at.y);
  await expectQuestions(firefox, PLANTS);
});
