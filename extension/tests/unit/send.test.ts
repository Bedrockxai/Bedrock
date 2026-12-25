import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { MessageError, sendToExtension, sendToTab } from '../../src/messaging/send';
import { capture, HASH, ID } from './samples';

const answer = (reply: unknown) => vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockResolvedValue(reply as never);
const code = (promise: Promise<unknown>) => promise.then(() => 'fine', (error: unknown) => (error instanceof MessageError ? error.code : `other: ${String(error)}`));

describe('sending', () => {
  beforeEach(() => fakeBrowser.reset());

  it('adds a request id and returns the checked answer', async () => {
    const send = answer({ ok: true, value: { capture, extra: 1 } });
    expect(await sendToExtension({ type: 'panel/ready', windowId: 1 })).toEqual({ capture });
    expect(send).toHaveBeenCalledWith({ type: 'panel/ready', windowId: 1, requestId: expect.stringMatching(/^[0-9a-f-]{36}$/) as string });
  });

  it.each([
    ['nobody listens', undefined, 'NOBODY'],
    ['it was refused', { ok: false, code: 'REFUSED' }, 'REFUSED'],
    ['it failed', { ok: false, code: 'FAILED' }, 'FAILED'],
    ['the answer has no wrapper', { capture }, 'BAD_REPLY'],
    ['the answer has the wrong shape', { ok: true, value: { capture: 5 } }, 'BAD_REPLY'],
  ])('says when %s', async (_, reply, expected) => {
    answer(reply);
    expect(await code(sendToExtension({ type: 'panel/ready' }))).toBe(expected);
  });

  it('knows the browser’s words for a missing page', async () => {
    const send = vi.spyOn(fakeBrowser.tabs, 'sendMessage');
    const insert = () => code(sendToTab(4, 0, { type: 'bg/insert', fieldId: ID, expectedHash: HASH, text: 'x', force: false }));
    send.mockRejectedValue(new Error('Could not establish connection. Receiving end does not exist.'));
    expect(await insert()).toBe('NOBODY');
    send.mockRejectedValue(new Error('No tab with id: 4.'));
    expect(await insert()).toBe('NOBODY');
    send.mockRejectedValue(new Error('Extension context invalidated.'));
    expect(await insert()).toBe('other: Error: Extension context invalidated.');
    expect(send).toHaveBeenCalledWith(4, expect.objectContaining({ type: 'bg/insert' }), { frameId: 0 });
  });
});
