import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { accessToken, keep, signOut } from '../../src/auth/session';
import { cancelSignIn, challengeOf, finishSignIn, startSignIn } from '../../src/auth/signIn';
import { account, onAccount } from '../../src/storage/account';

const PERSON = { email: 'person@example.com', plan: 'Free' };
const session = (n: number, minutes = 10) => ({ accessToken: `access-token-number-${n}`, expiresInSeconds: minutes * 60, refreshToken: `refresh-token-number-${n}`, account: PERSON });
const START = Date.parse('2026-12-25T10:00:00Z');
const CODE = 'one-time-code-1234';

const load = vi.fn<typeof fetch>();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const requests = () => load.mock.calls.map(([url, init]) => ({ url: String(url), body: JSON.parse(String(init?.body)) as unknown, headers: init?.headers }));
const stored = async () => ({ ...(await browser.storage.local.get(null)), ...(await browser.storage.session.get(null)) }) as Record<string, unknown>;
const later = (ms: number) => vi.setSystemTime(Date.now() + ms);
const api = (action: string) => `https://bedrockxai.com/api/user/profile?action=extension-${action}`;

/** The script for the connect page, the way the browser keeps it. */
let scripts: { id: string }[] = [];

beforeEach(() => {
  fakeBrowser.reset();
  vi.useFakeTimers({ toFake: ['Date'], now: START });
  vi.stubGlobal('fetch', load);
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubEnv('BROWSER', 'firefox');
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(fakeBrowser.runtime, 'getManifest').mockReturnValue({ version: '1.0.0' } as ReturnType<typeof fakeBrowser.runtime.getManifest>);
  scripts = [];
  vi.spyOn(browser.scripting, 'registerContentScripts').mockImplementation(async (added) => void scripts.push(...added));
  vi.spyOn(browser.scripting, 'getRegisteredContentScripts').mockImplementation(async () => scripts as never);
  vi.spyOn(browser.scripting, 'unregisterContentScripts').mockImplementation(async (gone) => {
    scripts = scripts.filter(({ id }) => !gone?.ids?.includes(id));
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('a token for the next request', () => {
  it('is null when nobody is signed in, and nobody is asked', async () => {
    expect(await accessToken()).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });

  it('is the one that is there, until 20 seconds before its end', async () => {
    await keep(session(1), START);
    later(10 * 60_000 - 21_000);
    expect(await accessToken()).toBe(session(1).accessToken);
    expect(load).not.toHaveBeenCalled();
    later(1000);
    load.mockResolvedValue(json(session(2)));
    expect(await accessToken()).toBe(session(2).accessToken);
    expect(requests()).toEqual([{ url: api('refresh'), body: { refreshToken: session(1).refreshToken }, headers: expect.not.objectContaining({ Authorization: expect.anything() as unknown }) as unknown }]);
    expect(await stored()).toMatchObject({ 'local.refresh': session(2).refreshToken, 'local.account': { ...PERSON, since: START } });
  });

  it('is renewed once for everybody who asks at the same time', async () => {
    await keep(session(1, 0.1), START);
    load.mockImplementation(async () => json(session(2)));
    expect(new Set(await Promise.all([accessToken(), accessToken(), accessToken('something old')]))).toEqual(new Set([session(2).accessToken]));
    expect(load).toHaveBeenCalledOnce();
  });

  it('is another one when the server refused it, but only as long as that one is still in use', async () => {
    await keep(session(1), START);
    load.mockResolvedValue(json(session(2)));
    expect(await accessToken(session(1).accessToken)).toBe(session(2).accessToken);
    expect(await accessToken(session(1).accessToken)).toBe(session(2).accessToken);
    expect(load).toHaveBeenCalledOnce();
  });

  it('does not come without a network, and the person stays signed in', async () => {
    await keep(session(1, 0.1), START);
    const before = await stored();
    load.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(accessToken()).rejects.toMatchObject({ code: 'SERVER_DOWN' });
    load.mockResolvedValue(json({ error: 'x' }, 503));
    await expect(accessToken()).rejects.toMatchObject({ code: 'SERVER_DOWN' });
    load.mockResolvedValue(json({ something: 'else' }));
    await expect(accessToken()).rejects.toMatchObject({ code: 'BAD_RESPONSE' });
    expect(await stored()).toEqual(before);
    load.mockResolvedValue(json(session(2)));
    expect(await accessToken()).toBe(session(2).accessToken);
  });

  it('does not come any more after the connection was ended on the website', async () => {
    await keep(session(1, 0.1), START);
    load.mockResolvedValue(json({ error: 'x', code: 'EXTENSION_SESSION_ENDED' }, 401));
    await expect(accessToken()).rejects.toMatchObject({ code: 'SIGNED_OUT' });
    expect(await stored()).toEqual({});
    expect(await accessToken()).toBeNull();
  });
});

describe('signing out', () => {
  it('forgets everything about the account and ends the session on the server', async () => {
    await keep(session(1), START);
    load.mockResolvedValue(json({ ok: true }));
    expect(await signOut()).toBe(true);
    expect(await stored()).toEqual({});
    expect(requests()).toMatchObject([{ url: api('disconnect'), body: { refreshToken: session(1).refreshToken } }]);
    expect(await signOut()).toBe(true);
    expect(load).toHaveBeenCalledOnce();
  });

  it('works without the server, and says that the server does not know', async () => {
    await keep(session(1), START);
    load.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await signOut()).toBe(false);
    expect(await stored()).toEqual({});
  });

  it('is not undone by a renewal that was on its way', async () => {
    await keep(session(1, 0.1), START);
    let answer: (response: Response) => void = () => undefined;
    load.mockImplementationOnce(() => new Promise((done) => (answer = done)));
    const token = accessToken();
    await vi.waitFor(() => expect(load).toHaveBeenCalled());
    load.mockResolvedValue(json({ ok: true }));
    await signOut();
    answer(json(session(2)));
    expect(await token).toBeNull();
    expect(await stored()).toEqual({});
  });
});

describe('signing in', () => {
  const parts = (address: string) => Object.fromEntries(new URL(address).searchParams) as { state: string; challenge: string };
  const verifier = async () => ((await stored())['session.connect'] as { verifier: string }).verifier;

  it('makes the challenge the way everybody does (the example of RFC 7636)', async () => {
    expect(await challengeOf('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });

  it('opens the page for connecting with a new state, and keeps the secret here', async () => {
    const address = await startSignIn();
    const { state, challenge } = parts(address);
    expect(address).toBe(`https://bedrockxai.com/extension/connect?state=${state}&challenge=${challenge}`);
    expect(state).toMatch(/^[\w-]{43}$/);
    expect(await verifier()).toMatch(/^[\w-]{43}$/);
    expect(challenge).toBe(await challengeOf(await verifier()));
    expect(address).not.toContain(await verifier());
    expect(await browser.storage.local.get(null)).toEqual({});
  });

  it('listens on that page only, and only while it waits', async () => {
    const { state } = parts(await startSignIn());
    expect(browser.scripting.registerContentScripts).toHaveBeenCalledExactlyOnceWith([
      { id: 'connect', js: ['content-scripts/connect.js'], matches: ['https://bedrockxai.com/extension/connect*'], runAt: 'document_start', persistAcrossSessions: false },
    ]);
    await startSignIn();
    expect(scripts).toHaveLength(1);
    await cancelSignIn(state);
    expect(scripts).toHaveLength(0);
  });

  it('keeps the page that is open already good for five minutes, then makes a new one', async () => {
    const first = await startSignIn();
    later(4 * 60_000);
    expect(await startSignIn()).toBe(first);
    later(5 * 60_000);
    expect(parts(await startSignIn()).state).not.toBe(parts(first).state);
  });

  it('swaps the code and the secret for a session', async () => {
    const changed = vi.fn();
    const stop = onAccount(changed);
    const { state } = parts(await startSignIn());
    const secret = await verifier();
    load.mockResolvedValue(json(session(1)));
    expect(await finishSignIn(CODE, state)).toBe(true);
    expect(requests()).toMatchObject([{ url: api('exchange'), body: { code: CODE, verifier: secret, browser: 'firefox' } }]);
    expect(await account.get()).toEqual({ ...PERSON, since: START });
    expect(changed).toHaveBeenLastCalledWith({ ...PERSON, since: START });
    expect(await accessToken()).toBe(session(1).accessToken);
    expect(scripts).toHaveLength(0);
    stop();
  });

  it('takes a code only once, also when two arrive at the same moment', async () => {
    const { state } = parts(await startSignIn());
    load.mockImplementation(async () => json(session(1)));
    expect((await Promise.all([finishSignIn(CODE, state), finishSignIn('another-code-56789', state)])).sort()).toEqual([false, true]);
    expect(load).toHaveBeenCalledOnce();
  });

  it('refuses a code that nobody here has asked for', async () => {
    expect(await finishSignIn(CODE, 's'.repeat(43))).toBe(false);
    const { state } = parts(await startSignIn());
    expect(await finishSignIn(CODE, 's'.repeat(43))).toBe(false);
    await cancelSignIn('s'.repeat(43));
    expect(load).not.toHaveBeenCalled();
    // The real one still works after that
    load.mockResolvedValue(json(session(1)));
    expect(await finishSignIn(CODE, state)).toBe(true);
  });

  it('refuses a code that comes too late or after the person has said no', async () => {
    const late = parts(await startSignIn());
    later(5 * 60_000);
    expect(await finishSignIn(CODE, late.state)).toBe(false);
    const no = parts(await startSignIn());
    await cancelSignIn(no.state);
    expect(await finishSignIn(CODE, no.state)).toBe(false);
    expect(load).not.toHaveBeenCalled();
    expect(await account.get()).toBeNull();
  });

  it('keeps nothing when the server does not take the code', async () => {
    const { state } = parts(await startSignIn());
    load.mockResolvedValue(json({ error: 'x', code: 'EXTENSION_CODE_INVALID' }, 400));
    expect(await finishSignIn(CODE, state)).toBe(false);
    expect(await stored()).toEqual({});
  });

  it('writes no code and no token into the log', async () => {
    const { state } = parts(await startSignIn());
    load.mockResolvedValue(json({ error: CODE, code: 'EXTENSION_CODE_INVALID' }, 400));
    await finishSignIn(CODE, state);
    await keep(session(1), START);
    load.mockRejectedValue(new TypeError(session(1).refreshToken));
    await signOut();
    const said = JSON.stringify(vi.mocked(console.warn).mock.calls);
    expect(said).not.toMatch(/one-time|token-number/);
    expect(console.warn).toHaveBeenCalledTimes(2);
  });
});
