import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import * as z from 'zod/mini';
import { broken, item } from '../../src/storage/items';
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
