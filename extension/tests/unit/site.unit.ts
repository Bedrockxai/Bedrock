// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { runOnSite } from '../../src/content/site';
import type { MessageType } from '../../src/messaging/protocol';
import { adapterFor } from '../../src/sites/registry';
import { FieldRuntime } from '../../src/sites/runtime';
import { byHand, get, openInsides } from './dom';
import { stage } from './stage';

const PAGE = '<div data-size="100 600 700 116"><textarea data-size="112 612 676 50">a plant app</textarea><button data-size="112 672 32 32"></button></div>';
const adapter = adapterFor('https://chatgpt.com/');
const KEY = '00000000-0000-4000-8000-000000000003';

let hidden: boolean;
let alive: boolean;
let roots: ShadowRoot[];
let runtime: FieldRuntime;
let stop: () => void = () => undefined;
const sent: { type: MessageType; captured?: { text: string } }[] = [];
/** Gives a message of the background to our script and returns the answer. */
let tell: (message: object) => Promise<unknown>;

const host = () => document.querySelector<HTMLElement>('bedrock-button');
const drawer = () => document.querySelector<HTMLElement>('bedrock-drawer');
const button = () => get('.button', roots.find((r) => r.host === host())!);
const press = () => button().dispatchEvent(byHand(new MouseEvent('click', { bubbles: true, cancelable: true })));
const wait = (ms = 600) => vi.advanceTimersByTimeAsync(ms);

async function run(browser = 'chrome') {
  vi.stubEnv('BROWSER', browser);
  const add = vi.spyOn(fakeBrowser.runtime.onMessage, 'addListener');
  runtime = new FieldRuntime(adapter);
  stop = runOnSite(adapter, runtime, () => alive);
  const listener = add.mock.calls[0]?.[0] as unknown as (m: unknown, s: object, answer: (reply: unknown) => void) => true | undefined;
  tell = (message) => new Promise((done) => void (listener({ requestId: KEY, ...message }, { id: fakeBrowser.runtime.id }, done) ?? done(undefined)));
  await wait();
}

beforeEach(() => {
  fakeBrowser.reset();
  // An empty drawer page is enough here
  Object.assign((window as unknown as { happyDOM: { settings: object } }).happyDOM.settings, { disableIframePageLoading: true, handleDisabledFileLoadingAsSuccess: true });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'performance'] });
  [hidden, alive, sent.length] = [false, true, 0];
  roots = openInsides();
  vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockImplementation(async (message: unknown) => {
    const { type } = message as { type: MessageType };
    sent.push(message as (typeof sent)[number]);
    return { ok: true, value: type === 'content/hello' ? { hidden } : type === 'content/open' ? { opened: 'panel' } : {} };
  });
  stage(PAGE);
});
afterEach(() => {
  stop();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('the button on one of the five sites', () => {
  it('comes after the background has said yes, and nothing of the text leaves the page', async () => {
    const read = vi.spyOn(FieldRuntime.prototype, 'capture');
    await run();
    expect(host()?.style.visibility).toBe('visible');
    expect(sent).toEqual([{ type: 'content/hello', requestId: expect.any(String) as string }]);
    expect(read).not.toHaveBeenCalled();
  });

  it('reads the box when it is pressed', async () => {
    await run();
    press();
    vi.useRealTimers();
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toMatchObject({ type: 'content/open', captured: { site: 'chatgpt', text: 'a plant app' } });
  });

  it('does not come where the person has hidden it, and comes when they change that', async () => {
    hidden = true;
    await run();
    expect(host()).toBeNull();
    expect(await tell({ type: 'bg/button', hidden: false })).toMatchObject({ ok: true });
    await wait();
    expect(host()?.style.visibility).toBe('visible');
    await tell({ type: 'bg/button', hidden: false });
    expect(document.querySelectorAll('bedrock-button')).toHaveLength(1);
    await tell({ type: 'bg/button', hidden: true });
    expect(host()).toBeNull();
  });

  it('goes at once when the person hides it, and says so to the background', async () => {
    await run();
    button().dispatchEvent(byHand(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })));
    get('.item', roots[0]!).dispatchEvent(byHand(new MouseEvent('click', { bubbles: true })));
    expect(host()).toBeNull();
    expect(sent.at(-1)?.type).toBe('content/hide');
  });

  it('turns while the panel writes for this box, and stops by itself when nobody says so', async () => {
    await run();
    const { fieldId } = (await runtime.capture({ given: get('textarea') }))!;
    const busy = () => button().getAttribute('aria-busy');
    await tell({ type: 'bg/busy', fieldId: KEY, busy: true });
    expect(busy()).toBeNull();
    await tell({ type: 'bg/busy', fieldId, busy: true });
    expect(busy()).toBe('true');
    await tell({ type: 'bg/busy', fieldId, busy: false });
    expect(busy()).toBe('false');
    await tell({ type: 'bg/busy', fieldId, busy: true });
    await wait(121_000);
    expect(busy()).toBe('false');
  });

  it('goes without a word when the extension was updated', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await run();
    alive = false;
    vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockRejectedValue(new Error('Extension context invalidated.'));
    press();
    vi.useRealTimers();
    await vi.waitFor(() => expect(host()).toBeNull());
    expect(warn).not.toHaveBeenCalled();
  });

  it('stays when the background does not answer, and says so', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await run();
    vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockRejectedValue(new Error('no answer'));
    press();
    vi.useRealTimers();
    await vi.waitFor(() => expect(warn).toHaveBeenCalledOnce());
    expect(host()).not.toBeNull();
  });
});

describe('the drawer', () => {
  const frame = () => get<HTMLIFrameElement>('iframe', roots.find((r) => r.host === drawer())!);
  /** Opens it, and its page loads. */
  const open = (key = KEY) => {
    const answer = tell({ type: 'bg/drawer', key });
    frame().dispatchEvent(new Event('load'));
    return answer;
  };

  it('does not exist in Chromium', async () => {
    await run('chrome');
    expect(await tell({ type: 'bg/drawer', key: KEY })).toBeUndefined();
    expect(drawer()).toBeNull();
  });

  it.each(['firefox', 'safari'])('opens in %s with the key, closed for the site', async (browser) => {
    await run(browser);
    const answered = vi.fn();
    const answer = tell({ type: 'bg/drawer', key: KEY }).then(answered);
    await wait();
    // The background wants to know when the frame has loaded
    expect(answered).not.toHaveBeenCalled();
    frame().dispatchEvent(new Event('load'));
    await answer;
    expect(answered).toHaveBeenCalledExactlyOnceWith({ ok: true, value: { open: KEY } });
    expect(drawer()?.parentElement).toBe(document.documentElement);
    expect(drawer()?.shadowRoot).toBeNull();
    expect(frame().src).toBe(`${fakeBrowser.runtime.getURL('/drawer.html' as never)}#${KEY}`);
    expect(frame().title).toBe('Bedrock');
    // A second click does not open a second one, and the background hears which one is open
    expect(await tell({ type: 'bg/drawer', key: KEY.replace('3', '4') })).toEqual({ ok: true, value: { open: KEY } });
    expect(document.querySelectorAll('bedrock-drawer')).toHaveLength(1);
  });

  it('gives the cursor back to the box when it closes', async () => {
    await run('firefox');
    press();
    await open();
    expect(document.activeElement).not.toBe(get('textarea'));
    expect(await tell({ type: 'bg/drawer', key: null })).toEqual({ ok: true, value: { open: null } });
    expect(drawer()).toBeNull();
    expect(document.activeElement).toBe(get('textarea'));
  });

  it('closing nothing moves no cursor, and it goes with our script', async () => {
    await run('firefox');
    press();
    await tell({ type: 'bg/drawer', key: null });
    expect(document.activeElement).not.toBe(get('textarea'));
    await open();
    stop();
    expect(drawer()).toBeNull();
    expect(host()).toBeNull();
  });
});
