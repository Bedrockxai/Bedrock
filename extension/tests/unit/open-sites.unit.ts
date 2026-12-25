import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { showOnSites, startOnSites } from '../../src/background/sites';

const NOBODY = new Error('Could not establish connection. Receiving end does not exist.');
const tabs = (...open: object[]) => vi.spyOn(fakeBrowser.tabs, 'query').mockResolvedValue(open as never);
const OPEN = [{ id: 1, url: 'https://chatgpt.com/c/1' }, { id: 2, url: 'https://bolt.new/' }, { id: 3, url: 'https://claude.ai/new' }, { url: 'https://v0.app/' }, { id: 5 }, { id: 6, url: 'https://bedrockxai.com/app' }];

beforeEach(() => fakeBrowser.reset());

describe('open pages of the five sites', () => {
  it('are told whether they may show the button', async () => {
    tabs(...OPEN);
    const send = vi.spyOn(fakeBrowser.tabs, 'sendMessage').mockResolvedValue({ ok: true, value: {} } as never);
    await showOnSites(['bolt']);
    expect(send.mock.calls.map(([tabId, message, options]) => [tabId, message, options])).toEqual([
      [1, expect.objectContaining({ type: 'bg/button', hidden: false }), { frameId: 0 }],
      [2, expect.objectContaining({ type: 'bg/button', hidden: true }), { frameId: 0 }],
      [3, expect.objectContaining({ type: 'bg/button', hidden: false }), { frameId: 0 }],
    ]);
  });

  it('may be asleep. Anything else that goes wrong is said', async () => {
    tabs(...OPEN);
    vi.spyOn(fakeBrowser.tabs, 'sendMessage').mockRejectedValue(NOBODY);
    await expect(showOnSites([])).resolves.toBeUndefined();
    vi.spyOn(fakeBrowser.tabs, 'sendMessage').mockResolvedValue({ ok: false, code: 'FAILED' } as never);
    await expect(showOnSites([])).rejects.toThrow('FAILED');
  });

  it('get the button after installing without being loaded again, and one bad tab does not stop the others', async () => {
    tabs(...OPEN);
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const executeScript = vi.fn(async ({ target }: { target: { tabId: number } }) => {
      if (target.tabId === 1) throw new Error('Cannot access contents of the page');
    });
    Object.assign(fakeBrowser, { scripting: { executeScript } });
    await startOnSites();
    expect(executeScript.mock.calls.map(([what]) => what)).toEqual([1, 2, 3].map((tabId) => ({ target: { tabId }, files: ['/content-scripts/sites.js'] })));
    expect(info).toHaveBeenCalledOnce();
  });
});
