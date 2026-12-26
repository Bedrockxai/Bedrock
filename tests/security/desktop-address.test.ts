// The desktop app keeps one address (OPEN-0123). Browser storage belongs to an address with its port, so a new port at
// every start emptied the settings, the privacy switches and the history. `electron` is mocked; the real local server
// runs. Temp folders only; no network beyond 127.0.0.1.
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const state = {
    userData: '',
    loadedUrls: [] as string[],
    appEvents: new Map<string, (...args: any[]) => any>(),
    pageEvents: new Map<string, (...args: any[]) => any>(),
    windowOpenHandler: null as null | ((d: { url: string }) => any),
    windowGone: false,
  };
  return { state, dialog: { showMessageBox: vi.fn(() => Promise.resolve({ response: 0 })) } };
});

vi.mock('electron', () => {
  const { state, dialog } = h;
  const webContents = {
    on: (event: string, fn: any) => state.pageEvents.set(event, fn),
    once: (event: string, fn: any) => state.pageEvents.set(`once:${event}`, fn),
    setWindowOpenHandler: (fn: any) => { state.windowOpenHandler = fn; },
    send: () => {},
    isDestroyed: () => false,
  };
  class BrowserWindow {
    webContents = webContents;
    setIcon() {} removeMenu() {} on() {}
    isDestroyed() { return state.windowGone; }
    loadURL(url: string) { state.loadedUrls.push(url); return Promise.resolve(); }
    loadFile() { state.loadedUrls.push('file'); return Promise.resolve(); }
  }
  return {
    app: {
      isPackaged: false, userAgentFallback: '',
      setAppUserModelId: () => {}, setAsDefaultProtocolClient: () => true, requestSingleInstanceLock: () => true,
      on: (event: string, fn: any) => state.appEvents.set(event, fn),
      whenReady: () => Promise.resolve(), getVersion: () => '0.0.0-test', getPath: () => state.userData, quit: () => {},
    },
    BrowserWindow, dialog,
    shell: { openExternal: vi.fn() },
    safeStorage: { isEncryptionAvailable: () => false },
    session: { defaultSession: { webRequest: { onHeadersReceived: () => {} }, setPermissionRequestHandler: () => {}, setPermissionCheckHandler: () => {} } },
    ipcMain: { handle: () => {} },
    nativeImage: { createFromPath: () => ({ isEmpty: () => true }) },
  };
});
vi.mock('electron-updater', () => ({ autoUpdater: null }));

const { state, dialog } = h;
const servers: http.Server[] = [];
const others: net.Server[] = [];
const file = () => path.join(state.userData, 'app-address.json');
const portOf = (url: string) => Number(new URL(url).port);
const until = async (done: () => boolean) => {
  for (let i = 0; i < 500 && !done(); i++) await new Promise((r) => setTimeout(r, 20));
  if (!done()) throw new Error('Waited too long');
};
const close = (server: net.Server) => new Promise<void>((done) => { (server as http.Server).closeAllConnections?.(); server.close(() => done()); });

/** One start of the app. Gives the port that its window shows. */
async function start(): Promise<number> {
  vi.resetModules();
  state.loadedUrls = [];
  state.pageEvents.clear();
  await import('../../dist-electron/main.js');
  await until(() => state.loadedUrls.length > 0);
  return portOf(state.loadedUrls[0]);
}
const quit = async () => { await Promise.all(servers.splice(0).map(close)); };
/** Another program that has the port. */
async function occupy(port: number): Promise<net.Server> {
  const server = net.createServer((socket) => socket.destroy());
  await new Promise<void>((done, fail) => server.once('error', fail).listen(port, '127.0.0.1', done));
  others.push(server);
  return server;
}

beforeEach(() => {
  state.userData = fs.mkdtempSync(path.join(os.tmpdir(), 'bedrock-address-'));
  state.windowGone = false;
  dialog.showMessageBox.mockClear();
  for (const how of ['log', 'warn', 'error'] as const) vi.spyOn(console, how).mockImplementation(() => {});
  const create = http.createServer.bind(http);
  vi.spyOn(http, 'createServer').mockImplementation(((...args: any[]) => {
    const server = (create as any)(...args);
    servers.push(server);
    return server;
  }) as any);
});
afterEach(async () => {
  await quit();
  await Promise.all(others.splice(0).map(close));
  vi.restoreAllMocks();
  fs.rmSync(state.userData, { recursive: true, force: true });
});

describe('the address of the desktop app', () => {
  it('is drawn once and is the same at every later start', async () => {
    const first = await start();
    expect(first).toBeGreaterThanOrEqual(20000);
    expect(first).toBeLessThanOrEqual(32767);
    expect(JSON.parse(fs.readFileSync(file(), 'utf-8'))).toEqual({ port: first });
    for (let i = 0; i < 3; i++) {
      await quit();
      expect(await start()).toBe(first);
    }
    expect(dialog.showMessageBox).not.toHaveBeenCalled();
  }, 30_000);

  it('is not the same on every computer', async () => {
    const drawn = new Set<number>();
    for (let i = 0; i < 4; i++) {
      drawn.add(await start());
      await quit();
      fs.rmSync(file());
    }
    expect(drawn.size).toBeGreaterThan(1);
  }, 30_000);

  it.each(['', 'not json', '{"port":"25000"}', '{"port":80}', '{"port":6666}', '{"port":65535}', '{"port":25000.5}', 'null'])('a file with %j is not used', async (text) => {
    fs.writeFileSync(file(), text);
    const port = await start();
    expect(port).toBeGreaterThanOrEqual(20000);
    expect(JSON.parse(fs.readFileSync(file(), 'utf-8'))).toEqual({ port });
  }, 30_000);

  it('waits a moment when the old version has not let go yet, as after an update', async () => {
    const first = await start();
    await quit();
    const old = await occupy(first);
    setTimeout(() => void close(others.splice(others.indexOf(old), 1)[0]), 600);
    expect(await start()).toBe(first);
    expect(dialog.showMessageBox).not.toHaveBeenCalled();
  }, 30_000);

  it('when another program has the port: never shows its page, says so once, and is back at the next start', async () => {
    const first = await start();
    await quit();
    const other = await occupy(first);

    const second = await start();
    expect(second).not.toBe(first);
    expect(JSON.parse(fs.readFileSync(file(), 'utf-8'))).toEqual({ port: first });
    state.pageEvents.get('once:did-finish-load')!();
    expect(dialog.showMessageBox).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(dialog.showMessageBox.mock.calls[0])).toContain('Nothing was deleted');

    // The other program's page would share the storage of our own address
    for (const url of [`http://127.0.0.1:${first}/`, `http://localhost:${first}/sso-callback`]) {
      const event = { preventDefault: vi.fn() };
      state.pageEvents.get('will-navigate')!(event, url);
      expect(event.preventDefault).toHaveBeenCalled();
      expect(state.windowOpenHandler!({ url }).action).toBe('deny');
    }
    expect(state.windowOpenHandler!({ url: `http://127.0.0.1:${second}/sso-callback` }).action).toBe('allow');

    await quit();
    await close(others.splice(others.indexOf(other), 1)[0]);
    expect(await start()).toBe(first);
  }, 30_000);

  it('a window that is opened again in the same run gets the same address, not a second server', async () => {
    const first = await start();
    state.windowGone = true;
    state.appEvents.get('activate')!();
    state.windowGone = false;
    await until(() => state.loadedUrls.length > 1);
    expect(portOf(state.loadedUrls[1])).toBe(first);
    expect(servers).toHaveLength(1);
  }, 30_000);

  it('pages are asked for again after an update instead of coming from the cache', async () => {
    const port = await start();
    const answer = await fetch(`http://127.0.0.1:${port}/`);
    if (answer.status === 200) expect(answer.headers.get('cache-control')).toBe('no-cache');
    else expect(answer.status).toBe(500); // dist/ was not built
  }, 30_000);
});
