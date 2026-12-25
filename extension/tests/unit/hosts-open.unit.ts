import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { detectCapabilities } from '../../src/hosts/capabilities';
import { openDrawer, placeOf } from '../../src/hosts/drawer';
import { openPanel } from '../../src/hosts/openPanel';
import { panelIsReady } from '../../src/hosts/ready';
import { isOurWindow, openWindow } from '../../src/hosts/window';

/** Gives the test browser the functions of a real one. */
function browserWith(apis: Record<string, unknown>) {
  for (const name of ['sidePanel', 'sidebarAction']) Reflect.deleteProperty(fakeBrowser, name);
  Object.assign(fakeBrowser, apis);
}
const windows = () => vi.spyOn(fakeBrowser.windows, 'create').mockResolvedValue({} as never);
const TAB = { tabId: 7, windowId: 3 };
/** Our script in the page. It tells which drawer is open: the new one, none, or one that was open before. */
const page = (open: 'new' | 'none' | (string & {})) =>
  vi.spyOn(fakeBrowser.tabs, 'sendMessage').mockImplementation(async (_tab: number, message: unknown) => {
    const { key } = message as { key: string | null };
    return { ok: true, value: { open: open === 'none' || key === null ? null : open === 'new' ? key : open } } as never;
  });
const asked = (spy: ReturnType<typeof page>) => spy.mock.calls.map(([tabId, message, options]) => [tabId, (message as { key: string | null }).key === null ? 'close' : 'open', options]);
/** The key that our script in the page got last. */
const lastKey = (spy: ReturnType<typeof page>) => (spy.mock.lastCall![1] as unknown as { key: string }).key;
/** Lets some time go by, and tells whether a window was opened in it. */
async function after(ms: number, create: ReturnType<typeof windows>) {
  await vi.advanceTimersByTimeAsync(ms);
  return create.mock.calls.length > 0;
}

beforeEach(() => {
  fakeBrowser.reset();
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  return () => vi.useRealTimers();
});

describe('which panel opens', () => {
  it('Chromium: the side panel, in the very moment of the click', async () => {
    const open = vi.fn(async () => undefined);
    const create = windows();
    browserWith({ sidePanel: { open } });
    const opened = openPanel('button', TAB);
    expect(open).toHaveBeenCalledExactlyOnceWith({ windowId: 3 });
    await vi.advanceTimersByTimeAsync(100);
    panelIsReady(3);
    expect(await opened).toBe('panel');
    await vi.advanceTimersByTimeAsync(3000);
    expect(create).not.toHaveBeenCalled();
  });

  it('a window when the panel refuses', async () => {
    const create = windows();
    browserWith({ sidePanel: { open: vi.fn(() => Promise.reject(new Error('no gesture'))) } });
    expect(await openPanel('command', TAB)).toBe('window');
    expect(create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: expect.stringContaining('/window.html?for=3') as string, type: 'popup', width: 440, height: 760 }));
  });

  it('a window when the panel says nothing for 1.5 seconds', async () => {
    const create = windows();
    browserWith({ sidePanel: { open: vi.fn(async () => undefined) } });
    const opened = openPanel('toolbar', TAB);
    await vi.advanceTimersByTimeAsync(1400);
    panelIsReady(8);
    expect(create).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(await opened).toBe('window');
    expect(create).toHaveBeenCalledOnce();
  });

  describe('a busy computer', () => {
    const chromium = (...pages: object[]) => {
      const getContexts = vi.fn(async () => pages);
      browserWith({ sidePanel: { open: vi.fn(async () => undefined) } });
      Object.assign(fakeBrowser.runtime, { getContexts });
      return getContexts;
    };

    it('a side panel that is still loading gets more time, and no window opens next to it', async () => {
      const create = windows();
      const getContexts = chromium({ contextType: 'SIDE_PANEL' });
      const opened = openPanel('button', TAB);
      expect(await after(6000, create)).toBe(false);
      expect(getContexts).toHaveBeenCalledExactlyOnceWith({ contextTypes: ['SIDE_PANEL'], windowIds: [3] });
      panelIsReady(3);
      expect(await opened).toBe('panel');
      expect(await after(20_000, create)).toBe(false);
    });

    it('but not without end: a panel that never answers is empty', async () => {
      const create = windows();
      chromium({ contextType: 'SIDE_PANEL' });
      const opened = openPanel('button', TAB);
      expect(await after(11_000, create)).toBe(false);
      expect(await after(1000, create)).toBe(true);
      expect(await opened).toBe('window');
    });

    it('a browser that has the function and no panel', async () => {
      const create = windows();
      chromium();
      openPanel('button', TAB).catch(() => undefined);
      expect(await after(1600, create)).toBe(true);
    });

    it('Firefox: the same for the sidebar', async () => {
      const create = windows();
      page('none');
      browserWith({ sidebarAction: { open: async () => undefined, isOpen: async () => true } });
      const opened = openPanel('toolbar', TAB);
      expect(await after(6000, create)).toBe(false);
      panelIsReady(3);
      expect(await opened).toBe('panel');
    });

    it('and for the drawer, once its page has used its key', async () => {
      const create = windows();
      const spy = page('new');
      browserWith({ sidebarAction: { open: async () => undefined, isOpen: async () => false } });
      const opened = openPanel('button', TAB);
      await vi.advanceTimersByTimeAsync(1000);
      vi.spyOn(fakeBrowser.windows, 'getAll').mockResolvedValue([] as never);
      expect(await placeOf(lastKey(spy), { id: 7, windowId: 3 })).not.toBeNull();
      expect(await after(6000, create)).toBe(false);
      panelIsReady(3);
      expect(await opened).toBe('drawer');
      expect(asked(spy).map(([, what]) => what)).toEqual(['open']);
    });

    it('a frame that has not loaded yet is waited for as well', async () => {
      const create = windows();
      browserWith({ sidebarAction: { open: async () => undefined, isOpen: async () => false } });
      vi.spyOn(fakeBrowser.tabs, 'sendMessage').mockImplementation(() => new Promise(() => undefined));
      const opened = openPanel('button', TAB);
      expect(await after(4000, create)).toBe(false);
      panelIsReady(3);
      expect(await opened).toBe('drawer');
    });

    it('a drawer that was open already stays, and the new key is thrown away', async () => {
      const create = windows();
      const old = '3f0c7a52-9f0e-4a86-9d0c-0a4c3d8b7e11';
      const spy = page(old);
      browserWith({ sidebarAction: { open: async () => undefined, isOpen: async () => false } });
      const opened = openPanel('button', TAB);
      expect(await after(6000, create)).toBe(false);
      panelIsReady(3);
      expect(await opened).toBe('drawer');
      expect(await placeOf(lastKey(spy), { id: 7, windowId: 3 })).toBeNull();
    });
  });

  describe('Firefox, where a click in the page does not open the sidebar', () => {
    const sidebar = (isOpen = false) => {
      const open = vi.fn(async () => undefined);
      browserWith({ sidebarAction: { open, isOpen: async () => isOpen } });
      return open;
    };

    it('the sidebar for the toolbar, the menu and the shortcut. A drawer in this tab closes', async () => {
      const open = sidebar();
      const spy = page('new');
      const opened = openPanel('menu', TAB);
      expect(open).toHaveBeenCalledOnce();
      panelIsReady(3);
      expect(await opened).toBe('panel');
      expect(asked(spy)).toEqual([[7, 'close', { frameId: 0 }]]);
    });

    it('the drawer for the button in the page', async () => {
      const open = sidebar();
      const create = windows();
      const spy = page('new');
      const opened = openPanel('button', TAB);
      await vi.advanceTimersByTimeAsync(100);
      panelIsReady(3);
      expect(await opened).toBe('drawer');
      expect(asked(spy)).toEqual([[7, 'open', { frameId: 0 }]]);
      expect(open).not.toHaveBeenCalled();
      expect(create).not.toHaveBeenCalled();
    });

    it('the sidebar for the button too, when it is open already', async () => {
      sidebar(true);
      const spy = page('new');
      expect(await openPanel('button', TAB)).toBe('panel');
      expect(spy).not.toHaveBeenCalled();
    });

    it('a window when the site does not allow our frame, and the empty drawer goes away', async () => {
      sidebar();
      const create = windows();
      const spy = page('new');
      const opened = openPanel('button', TAB);
      await vi.advanceTimersByTimeAsync(1600);
      expect(await opened).toBe('window');
      expect(asked(spy).map(([, what]) => what)).toEqual(['open', 'close']);
      expect(create).toHaveBeenCalledOnce();
      // Its key opens nothing any more
      const { key } = spy.mock.calls[0]![1] as unknown as { key: string };
      expect(await placeOf(key, { id: 7, windowId: 3 })).toBeNull();
    });

    it('a window when nobody in the page can show a drawer', async () => {
      sidebar();
      const create = windows();
      page('none');
      expect(await openPanel('button', TAB)).toBe('window');
      vi.spyOn(fakeBrowser.tabs, 'sendMessage').mockRejectedValue(new Error('Could not establish connection. Receiving end does not exist.'));
      expect(await openPanel('button', TAB)).toBe('window');
      expect(create).toHaveBeenCalledTimes(2);
    });
  });

  it('a tab where there are no windows, as on phones', async () => {
    browserWith({});
    page('none');
    const create = vi.spyOn(fakeBrowser.tabs, 'create').mockResolvedValue({} as never);
    const real = fakeBrowser.windows;
    Object.assign(fakeBrowser, { windows: undefined });
    try {
      expect(await openPanel('toolbar', TAB)).toBe('window');
    } finally {
      Object.assign(fakeBrowser, { windows: real });
    }
    expect(create).toHaveBeenCalledOnce();
  });
});

describe('the key of a drawer', () => {
  /** Opens a drawer in this tab and gives the key that our script in the page got. */
  const keyFor = async (tabId: number) => {
    const spy = page('new');
    const key = await openDrawer(tabId);
    expect(key).toBe(lastKey(spy));
    return key!;
  };
  const windows = (...ids: number[]) => vi.spyOn(fakeBrowser.windows, 'getAll').mockResolvedValue(ids.map((id) => ({ id })) as never);
  const works = async (key: string, tabId: number) => (await placeOf(key, { id: tabId, windowId: 1 })) !== null;

  it('works once, and tells the drawer where it is', async () => {
    windows(1, 4);
    const key = await keyFor(7);
    expect(await placeOf(key, { id: 7, windowId: 4, incognito: true })).toEqual({ tabId: 7, windowId: 4, isPrivate: true, windows: [1, 4] });
    expect(await placeOf(key, { id: 7, windowId: 4, incognito: true })).toBeNull();
  });

  it('works only in the tab that it was made for, and is used up by trying', async () => {
    windows(1);
    const key = await keyFor(7);
    expect(await works(key, 8)).toBe(false);
    expect(await works(key, 7)).toBe(false);
    expect(await placeOf(await keyFor(7), undefined)).toBeNull();
  });

  it('is new each time and cannot be guessed', async () => {
    windows(1);
    const [one, two] = [await keyFor(7), await keyFor(7)];
    expect(one).not.toBe(two);
    expect(await works('', 7)).toBe(false);
    expect(await works('constructor', 7)).toBe(false);
    // The last one opened a drawer, so an older one that was never used is not needed any more
    expect(await works(two, 7)).toBe(true);
    expect(await works(one, 7)).toBe(false);
  });
});

describe('the small window', () => {
  const page = (windowId: number) => fakeBrowser.runtime.getURL(`/window.html?for=${windowId}` as never);
  const tabs = (...open: object[]) => vi.spyOn(fakeBrowser.tabs, 'query').mockResolvedValue(open as never);

  it.each(['url', 'pendingUrl'])('there is one for each browser window: the open one comes to the front (%s)', async (name) => {
    const create = windows();
    const update = vi.spyOn(fakeBrowser.windows, 'update').mockResolvedValue({} as never);
    const activate = vi.spyOn(fakeBrowser.tabs, 'update').mockResolvedValue({} as never);
    tabs({ id: 1, windowId: 3 }, { id: 5, windowId: 9, [name]: page(3) });
    await openWindow(3);
    expect(create).not.toHaveBeenCalled();
    expect(activate).toHaveBeenCalledExactlyOnceWith(5, { active: true });
    expect(update).toHaveBeenCalledExactlyOnceWith(9, { focused: true });
    await openWindow(33);
    expect(create).toHaveBeenCalledOnce();
  });

  it('pressing the shortcut twice opens one', async () => {
    const create = windows();
    tabs();
    await Promise.all([openWindow(3), openWindow(3), openWindow(4)]);
    expect(create).toHaveBeenCalledTimes(2);
    await openWindow(3);
    expect(create).toHaveBeenCalledTimes(3);
  });

  it('knows its own address', () => {
    expect(isOurWindow(page(3))).toBe(true);
    for (const other of [undefined, '', 'https://example.org/window.html?for=3', fakeBrowser.runtime.getURL('/options.html' as never)]) expect(isOurWindow(other)).toBe(false);
  });
});

it('asks what the browser can do, not what it is called', () => {
  expect(detectCapabilities({ sidePanel: {}, scripting: {}, commands: {}, contextMenus: {} })).toEqual({ sidePanel: true, sidebarAction: false, scripting: true, contextMenus: true, commands: true });
  expect(detectCapabilities({ sidebarAction: {}, sidePanel: undefined })).toMatchObject({ sidePanel: false, sidebarAction: true });
});
