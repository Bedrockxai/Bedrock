import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import * as z from 'zod/mini';
import { listen } from '../../src/messaging/receive';
import { broken, item, serveSession } from '../../src/storage/items';
import { dropTab, linkOf, saveLink, savePending, takePending } from '../../src/storage/links';
import { capture, ID, OTHER_ID } from './samples';

beforeEach(() => {
  fakeBrowser.reset();
  broken.count = 0;
});

describe('a stored value', () => {
  const settings = item('local', 'local.test', z.object({ size: z.number() }), () => ({ size: 1 }));

  it('starts with the default, is stored and can be removed', async () => {
    expect(await settings.get()).toEqual({ size: 1 });
    await settings.set({ size: 2 });
    expect(await settings.get()).toEqual({ size: 2 });
    await settings.remove();
    expect(await settings.get()).toEqual({ size: 1 });
    expect(broken.count).toBe(0);
  });

  it('is dropped, counted and replaced by the default when it cannot be read', async () => {
    await fakeBrowser.storage.local.set({ 'local.test': { size: 'large' } });
    expect(await settings.get()).toEqual({ size: 1 });
    expect(broken.count).toBe(1);
    expect(await fakeBrowser.storage.local.get('local.test')).toEqual({});
  });

  it('loses nothing when two parts change it at once', async () => {
    await Promise.all(Array.from({ length: 20 }, () => settings.update((s) => ({ size: s.size + 1 }))));
    expect(await settings.get()).toEqual({ size: 21 });
  });

  it('is handed over only once, and only when it is the wanted one', async () => {
    await settings.set({ size: 3 });
    expect(await settings.take((s) => s.size === 4)).toBeNull();
    expect(await Promise.all([settings.take((s) => s.size === 3), settings.take((s) => s.size === 3)])).toEqual([{ size: 3 }, null]);
    expect(await fakeBrowser.storage.local.get('local.test')).toEqual({});
  });

  it('goes on after a change that failed', async () => {
    await expect(settings.update(() => { throw new Error('no'); })).rejects.toThrow('no');
    expect(await settings.update(() => ({ size: 5 }))).toEqual({ size: 5 });
  });
});

describe('our page in a frame of a web page in Firefox', () => {
  /** This page has no storage of the session, the background has. */
  const inFrame = <T>(run: (own: typeof item) => T): T => {
    const { session } = fakeBrowser.storage;
    Object.assign(fakeBrowser.storage, { session: undefined });
    try {
      return run(item);
    } finally {
      Object.assign(fakeBrowser.storage, { session });
    }
  };
  const Drafts = z.array(z.string());

  beforeEach(() => {
    vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockImplementation(async (message: unknown) => {
      let reply: unknown;
      const add = vi.spyOn(fakeBrowser.runtime.onMessage, 'addListener').mockImplementation((listener) => {
        const url = fakeBrowser.runtime.getURL('/drawer.html' as never);
        reply = new Promise((done) => (listener as (m: unknown, s: object, answer: (r: unknown) => void) => void)(message, { id: fakeBrowser.runtime.id, url, tab: { id: 7 }, frameId: 3 }, done));
      });
      listen({ 'panel/session': serveSession });
      add.mockRestore();
      return reply;
    });
  });

  it('keeps its draft through the background', async () => {
    const draft = inFrame((own) => own('session', 'session.draft', Drafts, () => []));
    expect(await draft.get()).toEqual([]);
    await draft.set(['one']);
    expect(await fakeBrowser.storage.session.get(null)).toEqual({ 'session.draft': ['one'] });
    expect(await draft.update((all) => [...all, 'two'])).toEqual(['one', 'two']);
    expect(await draft.get()).toEqual(['one', 'two']);
    await draft.remove();
    expect(await fakeBrowser.storage.session.get(null)).toEqual({});
  });

  it('cannot reach anything else there', async () => {
    await fakeBrowser.storage.session.set({ 'session.token': 'secret', 'session.drawers': {} });
    for (const key of ['session.token', 'session.drawers', 'session.connect']) {
      const other = inFrame((own) => own('session', key, z.unknown(), () => null));
      await expect(other.get()).rejects.toThrow();
      await expect(other.set('x')).rejects.toThrow();
    }
    expect(await fakeBrowser.storage.session.get('session.token')).toEqual({ 'session.token': 'secret' });
  });
});

describe('where a box is', () => {
  it('is kept for each box and forgotten with its tab', async () => {
    await saveLink(ID, { tabId: 4, frameId: 0, windowId: 1 });
    await saveLink(OTHER_ID, { tabId: 5, frameId: 2, windowId: 1 });
    expect(await linkOf(ID)).toEqual({ tabId: 4, frameId: 0, windowId: 1 });
    expect(await dropTab(4)).toEqual([ID]);
    expect(await dropTab(4)).toEqual([]);
    expect(await linkOf(ID)).toBeNull();
    expect(await linkOf(OTHER_ID)).not.toBeNull();
  });

  it('is only in the storage that ends with the browser', async () => {
    await saveLink(ID, { tabId: 4, frameId: 0, windowId: 1 });
    await savePending(capture);
    expect(await fakeBrowser.storage.local.get(null)).toEqual({});
  });
});

it('a text waits for the panel of its own window and is handed over once', async () => {
  await savePending(capture);
  expect(await takePending(2)).toBeNull();
  expect(await takePending(1)).toEqual(capture);
  expect(await takePending(1)).toBeNull();
});
