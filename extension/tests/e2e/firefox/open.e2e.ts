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

test('Alt+W opens the sidebar and asks about the text of the box', async ({ firefox }) => {
  await prepare(firefox, PLANTS);
  await firefox.press('Alt+w');
  await expectQuestions(firefox, PLANTS);
});

test('the line in the right-click menu opens the sidebar and asks about the text of the box', async ({ firefox }) => {
  const at = await prepare(firefox, PLANTS);
  await firefox.chooseFromMenu(at.x, at.y);
  await expectQuestions(firefox, PLANTS);
});
