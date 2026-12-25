import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { MessageType } from '../../src/messaging/protocol';
import { dropped, listen, mayAsk, type Handlers, type Sender } from '../../src/messaging/receive';
import { capture, messages } from './samples';

const self = { id: 'us', base: 'chrome-extension://us/' };
const panel: Sender = { id: 'us', url: 'chrome-extension://us/sidepanel.html' };
const panelInTab: Sender = { ...panel, url: 'chrome-extension://us/window.html', frameId: 0, tab: { id: 9 } };
const background: Sender = { id: 'us' };
const firefoxBackground: Sender = { id: 'us', url: 'chrome-extension://us/_generated_background_page.html' };
const onChatgpt: Sender = { id: 'us', url: 'https://chatgpt.com/c/1', frameId: 0, tab: { id: 4 } };
const onConnect: Sender = { ...onChatgpt, url: 'https://bedrockxai.com/extension/connect?state=x&challenge=y' };

describe('who may send what', () => {
  const cases: [string, Sender, MessageType, boolean][] = [
    ['the panel may insert', panel, 'panel/insert', true],
    ['a panel in a tab may insert', panelInTab, 'panel/insert', true],
    ['a script in a page may not act as the panel', onChatgpt, 'panel/insert', false],
    ['another extension may not act as the panel', { ...panel, id: 'them' }, 'panel/insert', false],
    ['a sender without an id may not', { url: panel.url }, 'panel/insert', false],
    ['an address that only starts alike may not', { id: 'us', url: 'chrome-extension://us.example/x' }, 'panel/insert', false],
    ['the button on one of the five sites may open', onChatgpt, 'content/open', true],
    ['a frame inside one of the five sites may not', { ...onChatgpt, frameId: 3 }, 'content/open', false],
    ['a look-alike site may not', { ...onChatgpt, url: 'https://chatgpt.com.example.org/' }, 'content/open', false],
    ['the panel may not act as a page', panelInTab, 'content/open', false],
    ['a page without a tab may not', { ...onChatgpt, tab: undefined }, 'content/open', false],
    ['the script on one of the five sites may ask whether to show the button', onChatgpt, 'content/hello', true],
    ['the script on any other page may not', { ...onChatgpt, url: 'https://example.org/' }, 'content/hello', false],
    ['the button may be hidden from its own page', onChatgpt, 'content/hide', true],
    ['but not from any other page', { ...onChatgpt, url: 'https://example.org/' }, 'content/hide', false],
    ['a script in a page cannot act as the drawer', onChatgpt, 'panel/drawer', false],
    ['nor close it for the panel', onChatgpt, 'panel/close', false],
    ['the drawer is our own page inside a tab', { ...panelInTab, url: 'chrome-extension://us/drawer.html#key', frameId: 5 }, 'panel/drawer', true],
    ['a page cannot open the drawer of another page', onChatgpt, 'bg/drawer', false],
    ['nor read what the panel keeps for the session', onChatgpt, 'panel/session', false],
    ['any page with our script may say that its box is gone', { ...onChatgpt, url: 'https://example.org/' }, 'content/fieldLost', true],
    ['a script in a page never gets a token', onChatgpt, 'panel/getToken', false],
    ['not even the script on the page for connecting', onConnect, 'panel/getToken', false],
    ['a script in a page cannot start a sign-in', onConnect, 'panel/signIn', false],
    ['the panel may ask for a token', panel, 'panel/getToken', true],
    ['another extension never gets a token', { ...panel, id: 'them' }, 'panel/getToken', false],
    ['the page for connecting may hand over a code', onConnect, 'content/connect', true],
    ['and may say that the person did not want to', onConnect, 'content/cancelled', true],
    ['a frame in it may not', { ...onConnect, frameId: 2 }, 'content/connect', false],
    ['another page of the website may not', { ...onConnect, url: 'https://bedrockxai.com/extension/connect/x' }, 'content/connect', false],
    ['a look-alike website may not', { ...onConnect, url: 'https://bedrockxai.com.example.org/extension/connect' }, 'content/connect', false],
    ['the website without HTTPS may not', { ...onConnect, url: 'http://bedrockxai.com/extension/connect' }, 'content/connect', false],
    ['one of the five sites may not', onChatgpt, 'content/connect', false],
    ['the panel may not hand over a code', panelInTab, 'content/connect', false],
    ['the background may ask a page', background, 'bg/insert', true],
    ['the background may ask a page in Firefox', firefoxBackground, 'bg/insert', true],
    ['a page may not act as the background', onChatgpt, 'bg/insert', false],
  ];
  it.each(cases)('%s', (_, sender, type, allowed) => {
    expect(mayAsk(type, sender, self)).toBe(allowed);
  });
});

describe('listening', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    dropped.invalid = 0;
    dropped.refused = 0;
  });

  /** Gives a message to the listener the way the browser does. */
  async function deliver(handlers: Handlers, message: unknown, sender: Sender = { id: fakeBrowser.runtime.id, url: fakeBrowser.runtime.getURL('/sidepanel.html') }) {
    const add = vi.spyOn(fakeBrowser.runtime.onMessage, 'addListener');
    listen(handlers);
    const listener = add.mock.calls[0]?.[0] as unknown as (m: unknown, s: Sender, answer: (reply: unknown) => void) => true | undefined;
    const answer = vi.fn();
    const open = listener(message, sender, answer);
    await new Promise((done) => setTimeout(done));
    return { open, reply: answer.mock.calls[0]?.[0] as unknown };
  }

  it('answers with what the handler returns and keeps the line open', async () => {
    expect(await deliver({ 'panel/ready': async () => ({ capture }) }, messages['panel/ready'])).toEqual({ open: true, reply: { ok: true, value: { capture } } });
  });

  it('throws an invalid message away and counts it', async () => {
    const handler = vi.fn();
    expect(await deliver({ 'panel/ready': handler }, { type: 'panel/ready' })).toEqual({ open: undefined, reply: undefined });
    expect(handler).not.toHaveBeenCalled();
    expect(dropped.invalid).toBe(1);
  });

  it('refuses the wrong sender and does nothing', async () => {
    const handler = vi.fn();
    const { reply } = await deliver({ 'panel/insert': handler }, messages['panel/insert'], { ...onChatgpt, id: fakeBrowser.runtime.id });
    expect(reply).toEqual({ ok: false, code: 'REFUSED' });
    expect(handler).not.toHaveBeenCalled();
    expect(dropped.refused).toBe(1);
  });

  it('leaves messages for other parts of the extension alone', async () => {
    expect(await deliver({}, messages['panel/ready'])).toEqual({ open: undefined, reply: undefined });
    expect(await deliver({ 'panel/ready': () => undefined }, messages['panel/ready'])).toEqual({ open: undefined, reply: undefined });
    expect(dropped).toEqual({ invalid: 0, refused: 0 });
  });

  it('says that something failed, without the reason', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const now = await deliver({ 'panel/ready': () => { throw new Error('private'); } }, messages['panel/ready']);
    const later = await deliver({ 'panel/ready': () => Promise.reject(new Error('private')) }, messages['panel/ready']);
    expect(now.reply).toEqual({ ok: false, code: 'FAILED' });
    expect(later.reply).toEqual({ ok: false, code: 'FAILED' });
    expect(log).toHaveBeenCalledTimes(2);
  });

  it('can stop listening', () => {
    const remove = vi.spyOn(fakeBrowser.runtime.onMessage, 'removeListener');
    listen({})();
    expect(remove).toHaveBeenCalledOnce();
  });
});
