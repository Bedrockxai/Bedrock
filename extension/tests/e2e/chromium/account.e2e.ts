import { createHash, randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { PERSON } from '../account.ts';
import type { Seen } from '../api.ts';
import { expect, test, type Extension } from '../chromium.ts';
import { ORIGIN } from '../server.ts';

interface Tokens {
  accessToken: string;
  refreshToken: string;
}
type Stored = Record<string, unknown>;

let page: Page;
let panel: Page;
test.beforeEach(({ extension }) => extension.forget());
test.afterEach(async ({ extension }) => {
  for (const open of extension.context.pages().slice(1)) await open.close();
});

/** The panel, opened with this idea from the box of a page. */
async function open(extension: Extension, idea: string) {
  page = await extension.openSite('/pages/prosemirror.html', 'Message', idea);
  panel = await extension.openSmallWindow();
}
const button = (name: string) => panel.getByRole('button', { name, exact: true });
const heading = (name: string | RegExp) => panel.getByRole('heading', { name });
const everything = async () => (await (await fetch(`${ORIGIN}/seen`)).json()) as Seen[];
const seen = async (path: string, words: string) => (await everything()).filter((s) => s.path + s.query === path && JSON.stringify([s.body, s.headers]).includes(words));
const REFRESH = '/api/user/profile?action=extension-refresh';

const stored = async (extension: Extension): Promise<Stored> =>
  (await extension.worker()).evaluate(async () => {
    const { chrome } = globalThis as unknown as { chrome: { storage: Record<'local' | 'session', { get(): Promise<object> }> } };
    return { ...(await chrome.storage.local.get()), ...(await chrome.storage.session.get()) };
  });
const store = async (extension: Extension, values: Record<'local' | 'session', Stored>) =>
  (await extension.worker()).evaluate(async ({ local, session }) => {
    const { chrome } = globalThis as unknown as { chrome: { storage: Record<'local' | 'session', { set(values: object): Promise<void> }> } };
    await Promise.all([chrome.storage.local.set(local), chrome.storage.session.set(session)]);
  }, values);

/** Somebody who has connected this browser before. */
async function signedIn(extension: Extension): Promise<Tokens> {
  const post = async (action: string, body: object, headers: Record<string, string> = {}) =>
    (await (await fetch(`${ORIGIN}/api/user/profile?action=extension-${action}`, { method: 'POST', headers, body: JSON.stringify(body) })).json()) as Tokens & { code: string };
  const verifier = randomBytes(32).toString('base64url');
  const { code } = await post('code', { challenge: createHash('sha256').update(verifier).digest('base64url') }, { 'x-website': 'signed-in' });
  const tokens = await post('exchange', { code, verifier, browser: 'chrome' });
  await store(extension, {
    session: { 'session.token': { token: tokens.accessToken, until: Date.now() + 600_000 } },
    local: { 'local.refresh': tokens.refreshToken, 'local.account': { ...PERSON, since: 1 } },
  });
  return tokens;
}
/** Ten minutes later, the token has only a few seconds left. */
const almostOver = (extension: Extension, { accessToken }: Tokens) => store(extension, { local: {}, session: { 'session.token': { token: accessToken, until: Date.now() + 15_000 } } });

/** Answers the first question and skips the others. */
async function answer() {
  await panel.getByRole('radio', { name: 'On my phone' }).click();
  for (const n of [2, 3, 4]) {
    await heading(new RegExp(`Question ${n} of 4`)).waitFor();
    await button('Skip').click();
  }
}

/** Presses the button in the panel and gives the page of the website that it opens. */
async function toWebsite(extension: Extension): Promise<Page> {
  const opened = extension.context.waitForEvent('page');
  await button('Continue with Bedrock').click();
  const website = await opened;
  await website.getByRole('heading', { name: 'Connect the Bedrock extension to this account?' }).waitFor();
  return website;
}

test('signing in: over the website, and the questions come by themselves', async ({ extension }) => {
  const idea = `plants for Sam ${Date.now()} [account]`;
  await open(extension, idea);
  await expect(heading('Bedrock')).toBeFocused();
  await expect(panel.getByText('Sign in to keep going. Your idea is saved.')).toBeVisible();

  const website = await toWebsite(extension);
  const { origin, pathname, searchParams } = new URL(website.url());
  expect(origin + pathname).toBe(`${ORIGIN}/extension/connect`);
  expect([...searchParams.keys()]).toEqual(['state', 'challenge']);
  await expect(panel.getByRole('main').getByText('Go on in the new tab. When it says Connected, come back here.')).toBeVisible();
  // Pressed again, the same page comes to the front
  await button('Continue with Bedrock').click();
  await expect.poll(() => website.evaluate(() => document.visibilityState)).toBe('visible');
  expect(extension.context.pages().filter((p) => p.url().includes('/extension/connect'))).toHaveLength(1);

  await website.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(website.getByRole('status')).toHaveText('Connected. You can close this tab.');
  await expect(heading(/Question 1 of 4/)).toBeVisible();

  // The secret behind the challenge was only sent in the exchange, and nothing secret was ever in an address
  const [first, second] = await seen('/api/ai/generate-questions', idea);
  const { 'session.token': token, 'local.refresh': refresh, ...rest } = await stored(extension);
  const access = (token as { token: string }).token;
  expect(first?.headers).not.toHaveProperty('authorization');
  expect(second?.headers.authorization).toBe(`Bearer ${access}`);
  const all = await everything();
  const exchange = all.find((s) => s.query === '?action=extension-exchange' && createHash('sha256').update(String(s.body.verifier)).digest('base64url') === searchParams.get('challenge'));
  expect(exchange?.body).toEqual({ code: expect.any(String) as unknown, verifier: expect.any(String) as unknown, browser: 'chrome' });
  for (const value of [exchange?.body.code, exchange?.body.verifier, access, refresh]) expect(all.map((s) => s.path + s.query).join()).not.toContain(value);
  expect(rest).toMatchObject({ 'local.account': PERSON });
  expect(rest).not.toHaveProperty('session.connect');
  const watching = await (await extension.worker()).evaluate(async () => {
    const { chrome } = globalThis as unknown as { chrome: { scripting: { getRegisteredContentScripts(): Promise<object[]> } } };
    return chrome.scripting.getRegisteredContentScripts();
  });
  expect(watching).toEqual([]);
});

test('no, thank you: nothing is connected, and it works the next time', async ({ extension }) => {
  await open(extension, 'plants for Kim [account]');
  const first = await toWebsite(extension);
  await first.getByRole('button', { name: 'Cancel' }).click();
  await expect.poll(async () => Object.keys(await stored(extension))).not.toContain('session.connect');
  expect(await stored(extension)).not.toHaveProperty('local.refresh');
  const second = await toWebsite(extension);
  expect(second.url()).not.toBe(first.url());
  await second.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(heading(/Question 1 of 4/)).toBeVisible();
});

test('the account in the settings: who it is, and signing out for good', async ({ extension }) => {
  const { refreshToken } = await signedIn(extension);
  await open(extension, '');
  await button('Menu').click();
  await button('Settings').click();
  await expect(panel.getByText(PERSON.email)).toBeVisible();
  await expect(panel.getByText('Plan: Free')).toBeVisible();
  await button('Sign out').click();
  await panel.getByRole('dialog', { name: 'Sign out?' }).getByRole('button', { name: 'Sign out' }).click();
  await panel.getByRole('dialog', { name: 'Delete the prompts on this device too?' }).getByRole('button', { name: 'Keep them' }).click();
  await expect(button('Continue with Bedrock')).toBeFocused();
  await expect(panel.getByText(PERSON.email)).toHaveCount(0);
  await expect.poll(() => seen('/api/user/profile?action=extension-disconnect', refreshToken)).toHaveLength(1);
  const left = await stored(extension);
  for (const gone of ['session.token', 'local.refresh', 'local.account']) expect(left).not.toHaveProperty([gone]);
});

test('the token ends between the questions and the writing: one renewal, and nobody notices', async ({ extension }) => {
  const tokens = await signedIn(extension);
  const idea = `plants for Lee ${Date.now()}`;
  await open(extension, idea);
  await answer();
  await almostOver(extension, tokens);
  await button('Write my prompt').click();
  await expect(panel.getByText('End of Rulebook')).toBeVisible();

  const [asked] = await seen('/api/ai/generate-questions', idea);
  const writing = await seen('/api/ai/synthesize', idea);
  expect(asked?.headers.authorization).toBe(`Bearer ${tokens.accessToken}`);
  expect(writing).toHaveLength(1);
  expect(writing[0]?.headers.authorization).toMatch(/^Bearer [\w-]{43}$/);
  expect(writing[0]?.headers.authorization).not.toBe(asked?.headers.authorization);
  expect(await seen(REFRESH, tokens.refreshToken)).toHaveLength(1);
});

test('a token the server does not take: questions are asked again by themselves, writing only when the person says so', async ({ extension }) => {
  const { accessToken } = await signedIn(extension);
  const idea = `plants for Ada ${Date.now()} [clear] [token refused once] [write:token refused once]`;
  await open(extension, idea);
  await expect(heading('Something went wrong.')).toBeVisible();
  const asked = await seen('/api/ai/generate-questions', idea);
  expect(asked).toHaveLength(2);
  expect(asked[0]?.headers.authorization).toBe(`Bearer ${accessToken}`);
  expect(asked[1]?.headers.authorization).not.toBe(asked[0]?.headers.authorization);
  expect(await seen('/api/ai/synthesize', idea)).toHaveLength(1);
  await button('Try again').click();
  await expect(panel.getByText('End of Rulebook')).toBeVisible();
  const writing = await seen('/api/ai/synthesize', idea);
  expect(new Set(writing.map((s) => s.headers.authorization)).size).toBe(2);
});

test('the connection was ended on the website: sign in again, and every answer is still there', async ({ extension }) => {
  const tokens = await signedIn(extension);
  await open(extension, 'plants for Bo');
  await answer();
  await fetch(`${ORIGIN}/end-connection`, { headers: { authorization: `Bearer ${tokens.accessToken}` } });
  await almostOver(extension, tokens);
  await button('Write my prompt').click();
  await expect(panel.getByText('Sign in to keep going. Your answers are saved.')).toBeVisible();
  expect(await stored(extension)).not.toHaveProperty('local.account');

  const website = await toWebsite(extension);
  await website.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(heading('Ready when you are')).toBeVisible();
  await expect(panel.getByText('On my phone')).toBeVisible();
  expect(await seen('/api/ai/synthesize', 'plants for Bo')).toEqual([]);
  await button('Write my prompt').click();
  await expect(panel.getByText('End of Rulebook')).toBeVisible();
});

test('somebody else’s code: refused, and the real one still works', async ({ extension }) => {
  await open(extension, 'plants for Max [account]');
  const website = await toWebsite(extension);
  const asked = (await everything()).filter((s) => s.query === '?action=extension-exchange').length;
  await website.evaluate(() => window.postMessage({ type: 'bedrock-extension/connect', version: 1, code: 'x'.repeat(43), state: 'y'.repeat(43) }, location.origin));
  await expect(website.getByRole('status')).toHaveText('That did not work. Open the extension and try again.');
  // The right state from a frame inside the page is not from the page either
  await website.evaluate((state) => {
    const frame = document.body.appendChild(document.createElement('iframe'));
    frame.srcdoc = `<script>parent.postMessage({ type: 'bedrock-extension/connect', version: 1, code: 'x'.repeat(43), state: '${state}' }, '*')</script>`;
    return new Promise((done) => (frame.onload = done));
  }, new URL(website.url()).searchParams.get('state'));
  expect((await everything()).filter((s) => s.query === '?action=extension-exchange')).toHaveLength(asked);
  expect(await stored(extension)).not.toHaveProperty('local.refresh');
  await website.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(heading(/Question 1 of 4/)).toBeVisible();
});

test('a script in a page gets no token and sees nothing that is stored', async ({ extension }) => {
  await signedIn(extension);
  await open(extension, 'plants');
  const tries = () =>
    extension.asContentScript(page, async () => {
      const { chrome } = globalThis as unknown as { chrome: { runtime: { sendMessage(m: object): Promise<unknown> }; storage: Record<'local' | 'session', { get(): Promise<object> }> } };
      const read = (area: 'local' | 'session') => Promise.resolve().then(() => chrome.storage[area].get()).then(Object.keys, () => 'not allowed');
      return {
        token: await chrome.runtime.sendMessage({ type: 'panel/getToken', requestId: crypto.randomUUID() }),
        signOut: await chrome.runtime.sendMessage({ type: 'panel/signOut', requestId: crypto.randomUUID() }),
        local: await read('local'),
        session: await read('session'),
      };
    });
  const refused = { ok: false, code: 'REFUSED' };
  expect(await tries()).toEqual({ token: refused, signOut: refused, local: 'not allowed', session: 'not allowed' });
  expect(await stored(extension)).toHaveProperty(['local.refresh']);
});

test('the prompts in the account: more of them, searching, opening, copying and deleting', async ({ extension }) => {
  await signedIn(extension);
  await open(extension, '');
  await button('Menu').click();
  await button('Recent prompts').click();
  await expect(panel.getByText('No prompts yet. Your first one will show up here.')).toBeVisible();
  await expect(heading('In your account')).toBeVisible();
  const items = panel.getByRole('listitem');
  await expect(items).toHaveCount(30);
  await button('Show more').click();
  await expect(items).toHaveCount(33);
  await expect(button('Show more')).toHaveCount(0);

  await panel.getByRole('searchbox').fill('JAZZ');
  await expect(items).toHaveCount(1);
  await button('Options for Poster for a jazz festival').click();
  await panel.getByRole('dialog').getByRole('button', { name: 'Copy' }).click();
  await expect(panel.getByText('Copied').first()).toBeVisible();
  await button('Options for Poster for a jazz festival').click();
  await panel.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(panel.getByText('It will be removed from your account, on every device.')).toBeVisible();
  await panel.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(panel.getByText('Nothing matches. Try another word.')).toBeVisible();

  await panel.getByRole('searchbox').fill('plant care');
  await items.getByRole('button').first().click();
  await expect(heading('Your prompt')).toBeAttached();
  await expect(panel.getByText('Everything about it.')).toBeVisible();
});
