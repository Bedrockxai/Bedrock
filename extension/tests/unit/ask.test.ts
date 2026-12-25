import { beforeEach, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { ApiError } from '../../src/api/errors';
import { askForToken } from '../../src/auth/ask';

const answer = (value: object) => vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockResolvedValue({ ok: true, value } as never);
const problem = (promise: Promise<unknown>) => promise.then(() => 'none', (error: unknown) => (error instanceof ApiError ? error.code : `other: ${String(error)}`));

beforeEach(() => fakeBrowser.reset());

it('asks the background for a token, and says which one was refused', async () => {
  const send = answer({ token: 'a-good-token-from-the-background' });
  expect(await askForToken()).toBe('a-good-token-from-the-background');
  expect(send).toHaveBeenLastCalledWith({ type: 'panel/getToken', requestId: expect.any(String) as unknown });
  await askForToken('the-old-one-that-was-refused');
  expect(send).toHaveBeenLastCalledWith({ type: 'panel/getToken', refused: 'the-old-one-that-was-refused', requestId: expect.any(String) as unknown });
});

it('is null when nobody is signed in', async () => {
  answer({ token: null });
  expect(await askForToken()).toBeNull();
});

it.each([
  ['the person has to sign in again', 'SIGNED_OUT', 'SIGNED_OUT'],
  ['there is no network', 'OFFLINE', 'OFFLINE'],
  ['the background is newer and has a word that this page does not know', 'SOMETHING_NEW', 'UNKNOWN'],
])('is an error for the person when %s', async (_, word, expected) => {
  answer({ token: null, problem: word });
  expect(await problem(askForToken())).toBe(expected);
});
