import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { detectCapabilities } from '../../src/hosts/capabilities';
import { openPanel } from '../../src/hosts/openPanel';
import { panelIsReady } from '../../src/hosts/ready';
import { isOurWindow, openWindow } from '../../src/hosts/window';

/** Gives the test browser the functions of a real one. */
function browserWith(apis: Record<string, unknown>) {
  for (const name of ['sidePanel', 'sidebarAction']) Reflect.deleteProperty(fakeBrowser, name);
  Object.assign(fakeBrowser, apis);
}
const windows = () => vi.spyOn(fakeBrowser.windows, 'create').mockResolvedValue({} as never);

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
    const opened = openPanel('button', 3);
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
    expect(await openPanel('command', 3)).toBe('window');
    expect(create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: expect.stringContaining('/window.html?for=3') as string, type: 'popup', width: 440, height: 760 }));
  });

  it('a window when the panel says nothing for 1.5 seconds', async () => {
    const create = windows();
    browserWith({ sidePanel: { open: vi.fn(async () => undefined) } });
    const opened = openPanel('toolbar', 3);
    await vi.advanceTimersByTimeAsync(1400);
    panelIsReady(8);
    expect(create).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(await opened).toBe('window');
    expect(create).toHaveBeenCalledOnce();
  });

  it('Firefox: the sidebar for the toolbar, a window for the button in the page', async () => {
    const open = vi.fn(async () => undefined);
    const create = windows();
    browserWith({ sidebarAction: { open } });
    const opened = openPanel('menu', 3);
    panelIsReady(3);
    expect(await opened).toBe('panel');
    expect(await openPanel('button', 3)).toBe('window');
    expect(open).toHaveBeenCalledOnce();
    expect(create).toHaveBeenCalledOnce();
  });

  it('a tab where there are no windows, as on phones', async () => {
    browserWith({});
    const create = vi.spyOn(fakeBrowser.tabs, 'create').mockResolvedValue({} as never);
    const real = fakeBrowser.windows;
    Object.assign(fakeBrowser, { windows: undefined });
    try {
      expect(await openPanel('toolbar', 3)).toBe('window');
    } finally {
      Object.assign(fakeBrowser, { windows: real });
    }
    expect(create).toHaveBeenCalledOnce();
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
