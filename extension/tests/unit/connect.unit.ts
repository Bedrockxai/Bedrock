// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { hearWebsite } from '../../src/content/connect';
import { STATE } from './samples';

const PAGE = 'https://bedrockxai.com/extension/connect?state=x&challenge=y';
const CONNECT = { type: 'bedrock-extension/connect', version: 1, code: 'one-time-code-1234', state: STATE };
const send = vi.fn();
const said = vi.fn();
let stop: () => void = () => undefined;

const go = (address: string) => (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(address);
/** A message as the browser delivers it. `isTrusted`: the browser made it, not a script. */
async function arrive(data: unknown, { origin = 'https://bedrockxai.com', source = window as MessageEventSource | null, isTrusted = true } = {}) {
  const event = new MessageEvent('message', { data, origin, source });
  Object.defineProperty(event, 'isTrusted', { value: isTrusted });
  window.dispatchEvent(event);
  await new Promise((done) => setTimeout(done));
}

beforeEach(() => {
  go(PAGE);
  vi.spyOn(browser.runtime, 'sendMessage').mockImplementation(send);
  vi.spyOn(window, 'postMessage').mockImplementation(said);
  send.mockResolvedValue({ ok: true, value: { ok: true } });
  stop = hearWebsite();
});
afterEach(() => stop());

describe('the script on the connect page', () => {
  it('passes the code on and tells the page how it went', async () => {
    await arrive(CONNECT);
    expect(send).toHaveBeenCalledExactlyOnceWith({ type: 'content/connect', code: CONNECT.code, state: STATE, requestId: expect.any(String) as string });
    expect(said).toHaveBeenCalledExactlyOnceWith({ type: 'bedrock-extension/connected', version: 1, ok: true }, 'https://bedrockxai.com');
  });

  it('tells the page when it did not work', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    send.mockResolvedValueOnce({ ok: true, value: { ok: false } });
    await arrive(CONNECT);
    send.mockResolvedValueOnce({ ok: false, code: 'REFUSED' });
    await arrive(CONNECT);
    expect(said.mock.calls.map(([message]) => (message as { ok: boolean }).ok)).toEqual([false, false]);
  });

  it('passes on that the person does not want to', async () => {
    send.mockResolvedValue({ ok: true, value: {} });
    await arrive({ type: 'bedrock-extension/cancelled', version: 1, state: STATE });
    expect(send).toHaveBeenCalledExactlyOnceWith({ type: 'content/cancelled', state: STATE, requestId: expect.any(String) as string });
    expect(said).not.toHaveBeenCalled();
  });

  it.each<[string, unknown, Parameters<typeof arrive>[1]]>([
    ['from a frame or another window', CONNECT, { source: null }],
    ['from another website', CONNECT, { origin: 'https://example.org' }],
    ['made by a script', CONNECT, { isTrusted: false }],
    ['of another version', { ...CONNECT, version: 2 }, {}],
    ['without a code', { ...CONNECT, code: undefined }, {}],
    ['that is its own answer', { type: 'bedrock-extension/connected', version: 1, ok: true }, {}],
    ['that is something else', 'hello', {}],
  ])('ignores a message %s', async (_, data, from) => {
    await arrive(data, from);
    expect(send).not.toHaveBeenCalled();
    expect(said).not.toHaveBeenCalled();
  });

  it('is silent after it was stopped', async () => {
    stop();
    await arrive(CONNECT);
    expect(send).not.toHaveBeenCalled();
  });

  it.each(['https://bedrockxai.com/', 'https://bedrockxai.com/extension/connected', 'https://bedrockxai.com/extension/connect/', 'https://www.bedrockxai.com/extension/connect'])('does nothing on %s', async (address) => {
    stop();
    go(address);
    stop = hearWebsite();
    await arrive(CONNECT, { origin: new URL(address).origin });
    expect(send).not.toHaveBeenCalled();
  });
});
