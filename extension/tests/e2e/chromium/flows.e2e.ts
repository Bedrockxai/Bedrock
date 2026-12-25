import type { Page } from '@playwright/test';
import { PLANTS, WRITTEN, type Seen } from '../api.ts';
import { expect, test, type Extension } from '../chromium.ts';
import { ORIGIN } from '../server.ts';

let page: Page;
let panel: Page;
test.beforeEach(({ extension }) => extension.forget());
test.afterEach(async () => {
  await panel.close();
  await page.close();
});

/** The panel, opened with this idea from the box of a page. `[clear]` in it: Bedrock has no questions. */
async function open(extension: Extension, idea: string) {
  page = await extension.openSite('/pages/prosemirror.html', 'Message', idea);
  panel = await extension.openSmallWindow();
}
const button = (name: string) => panel.getByRole('button', { name, exact: true });
/** What can be seen. The same words can be in the part that is only read out. */
const shown = (text: string) => panel.locator('p, span', { hasText: text }).and(panel.locator(':not([role=status], [role=status] *)')).first();
const pageText = () => page.evaluate(() => window.report.text());
const everything = async () => (await (await fetch(`${ORIGIN}/seen`)).json()) as Seen[];
/** What the server got about this idea. Another browser may be asking at the same time. */
const seen = async (path: string, idea: string) => (await everything()).filter((s) => s.path === path && JSON.stringify(s.body).includes(idea));

test('stop in the middle: the text stays, and writing starts again only when the person says so', async ({ extension }) => {
  const idea = 'plants one [clear] [write:endless]';
  await open(extension, idea);
  await panel.getByText('Paragraph 3').waitFor();
  const started = Date.now();
  await button('Stop writing').click();
  await expect(shown('Stopped. You can keep this or write it again.')).toBeVisible();
  expect(Date.now() - started).toBeLessThan(700);
  await expect(panel.getByText('Paragraph 3')).toBeVisible();
  await expect(button('Copy')).toBeVisible();
  expect(await seen('/api/ai/synthesize', idea)).toMatchObject([{ aborted: true }]);

  await button('Write it again').click();
  await expect(panel.getByText('Paragraph 1.')).toBeVisible();
  expect(await seen('/api/ai/synthesize', idea)).toHaveLength(2);
});

test('closed in the middle: the draft is there, and nothing is sent until the person goes on', async ({ extension }) => {
  const idea = 'plants two [clear] [write:endless]';
  await open(extension, idea);
  await panel.getByText('Paragraph 3').waitFor();
  await panel.close();
  panel = await extension.openSmallWindow();
  await expect(panel.getByRole('heading', { name: 'The panel was closed while Bedrock was writing' })).toBeVisible();
  await expect(panel.getByText('Paragraph 2')).toBeVisible();
  expect(await seen('/api/ai/synthesize', idea)).toHaveLength(1);
  await button('Continue').click();
  await expect(button('Stop writing')).toBeVisible();
  await expect.poll(async () => (await seen('/api/ai/synthesize', idea)).length).toBe(2);
});

test('closed at a question: the same question and the answers are there again', async ({ extension }) => {
  await open(extension, PLANTS);
  await panel.getByRole('radio', { name: 'On my phone' }).click();
  await panel.getByRole('checkbox', { name: 'Watering' }).click();
  await panel.close();
  panel = await extension.openSmallWindow();
  await expect(panel.getByRole('checkbox', { name: 'Watering' })).toBeChecked();
  await button('Back').click();
  await expect(panel.getByRole('radio', { name: 'On my phone' })).toBeChecked();
});

test('too many requests: a countdown, then it works', async ({ extension }) => {
  await open(extension, `plants ${Date.now()} [busy once]`);
  await expect(panel.getByRole('heading', { name: /^Too many requests right now\. Try again in [12] seconds?\.$/ })).toBeVisible();
  await expect(panel.getByText('Your idea is saved.')).toBeVisible();
  await expect(button('Try again')).toBeDisabled();
  await button('Try again').click({ timeout: 4000 });
  await expect(panel.getByRole('heading', { name: /Question 1 of 4/ })).toBeVisible();
});

test('the allowance is used up: it says when it comes back, and leads to the plans', async ({ extension }) => {
  await open(extension, 'plants [quota]');
  await expect(panel.getByRole('heading', { name: 'Your allowance is used up for now. It comes back over the next five hours.' })).toBeVisible();
  await expect(button('See plans')).toBeEnabled();
  await button('Back to your idea').click();
  await expect(panel.getByRole('textbox')).toHaveValue('plants [quota]');
});

test('without a connection, and with it again', async ({ extension }) => {
  await open(extension, '');
  await extension.context.setOffline(true);
  try {
    await panel.getByRole('textbox').fill(PLANTS);
    await panel.keyboard.press('Enter');
    await expect(panel.getByRole('heading', { name: 'You’re offline.' })).toBeVisible();
    await expect(panel.getByText('Your idea is saved.')).toBeVisible();
  } finally {
    await extension.context.setOffline(false);
  }
  await button('Try again').click();
  await expect(panel.getByRole('heading', { name: /Question 1 of 4/ })).toBeVisible();
});

test('the text on the page has changed: the person decides', async ({ extension }) => {
  await extension.context.grantPermissions(['clipboard-read']);
  await open(extension, 'plants [clear]');
  await button('Insert into 127.0.0.1').waitFor();
  await page.getByLabel('Message').press('End');
  await page.keyboard.type(' and herbs');

  await button('Insert into 127.0.0.1').click();
  await expect(panel.getByRole('dialog', { name: 'The text on the page changed. Replace it anyway?' })).toBeVisible();
  await button('Copy instead').click();
  expect(await pageText()).toBe('plants [clear] and herbs');
  await expect.poll(() => panel.evaluate(async () => (await navigator.clipboard.readText()).replaceAll('\r\n', '\n'))).toBe(WRITTEN);

  await button('Insert into 127.0.0.1').click();
  await button('Replace').click();
  await expect(shown('Inserted.')).toBeVisible();
  expect(await pageText()).toBe(WRITTEN);
  await button('Undo').click();
  await expect(shown('Your text is back')).toBeVisible();
  expect(await pageText()).toBe('plants [clear] and herbs');
});

test('the box is gone: it says so, and copying still works', async ({ extension }) => {
  await open(extension, 'plants [clear]');
  await button('Insert into 127.0.0.1').waitFor();
  await page.evaluate(() => document.querySelector('form')?.remove());
  await button('Insert into 127.0.0.1').click();
  await expect(panel.getByRole('alert')).toHaveText('The text box on the page is gone.');
  await expect(button('Insert into 127.0.0.1')).toHaveCount(0);
  await button('Copy prompt').last().click();
  await expect(button('Copied').last()).toBeVisible();
});

test('the browser has put the background to sleep between two steps', async ({ extension }) => {
  await open(extension, 'plants [clear]');
  await button('Insert into 127.0.0.1').waitFor();
  await extension.stopWorker();
  await button('Insert into 127.0.0.1').click();
  await expect(shown('Inserted.')).toBeVisible();
  expect(await pageText()).toBe(WRITTEN);
  await extension.stopWorker();
  await button('Undo').click();
  await expect(shown('Your text is back')).toBeVisible();
  expect(await pageText()).toBe('plants [clear]');
});

test('another idea from the page while one is open: nothing is thrown away without asking', async ({ extension }) => {
  await open(extension, PLANTS);
  await panel.getByRole('radio', { name: 'On my phone' }).click();
  await page.getByLabel('Message').press('Control+A');
  await page.keyboard.type('a poster for our party');
  await extension.sendCommand();
  await expect(panel.getByRole('dialog', { name: 'Start a new prompt?' })).toBeVisible();
  await button('Keep this one').click();
  await expect(panel.getByRole('checkbox', { name: 'Watering' })).toBeVisible();

  await extension.sendCommand();
  await button('Start new').click();
  await expect(panel.getByText('a poster for our party')).toBeVisible();
  await expect(panel.getByRole('heading', { name: /Question 1 of 4/ })).toBeVisible();
  expect(extension.context.pages().filter((p) => p.url().includes('/window.html'))).toHaveLength(1);
});

test('an idea Bedrock cannot see: examples, and a way on', async ({ extension }) => {
  await open(extension, 'hello [vague]');
  await expect(panel.getByRole('heading', { name: 'Tell Bedrock what you want to make' })).toBeVisible();
  await button('Continue anyway').click();
  await expect(panel.getByRole('heading', { name: /Question 1 of 4/ })).toBeVisible();
});

test('a change that does not work keeps the prompt and the words', async ({ extension }) => {
  await open(extension, 'plants [clear]');
  const box = panel.getByRole('textbox', { name: 'Ask for a change' });
  await box.fill('shorter [down]');
  await box.press('Enter');
  await expect(panel.getByRole('alert')).toHaveText(/The AI service isn’t answering\..*Your prompt is unchanged\./);
  await expect(box).toHaveValue('shorter [down]');
  await expect(panel.getByText('End of Rulebook')).toBeVisible();
});

test('a prompt that was cut off is never called finished', async ({ extension }) => {
  await open(extension, 'plants [clear] [write:cut]');
  await expect(shown('This answer stopped early, so the end may be missing.')).toBeVisible();
  await expect(button('Write it again')).toBeVisible();
  await expect(panel.getByRole('heading', { name: /PlantWater/ })).toBeVisible();
});

test('what leaves the browser: the idea and the answers, and nothing about the page', async ({ extension }) => {
  const idea = 'plants for the balcony';
  await open(extension, idea);
  await panel.getByRole('radio', { name: 'On my phone' }).click();
  const requests = await seen('/api/ai/generate-questions', idea);
  expect(requests).toHaveLength(1);
  const [asked] = requests;
  expect(asked?.headers).toMatchObject({ 'x-bedrock-client': 'extension/1.0.0', 'content-type': 'application/json' });
  for (const header of ['cookie', 'referer', 'authorization']) expect(asked?.headers).not.toHaveProperty(header);
  expect(asked?.body).toMatchObject({ ideaText: idea });
  const sent = JSON.stringify([asked?.body, Object.entries(asked?.headers ?? {}).filter(([name]) => name !== 'host')]);
  expect(sent).not.toMatch(/127\.0\.0\.1|prosemirror/i);
  // The browser asks nobody first whether it may, because the extension has the permission for this address
  expect((await everything()).filter((s) => s.method === 'OPTIONS')).toEqual([]);
});
