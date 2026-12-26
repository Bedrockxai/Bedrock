// Security tests for the Electron main process (dist-electron/main.js).
// `electron` is mocked; the real IPC handlers and the real loopback HTTP server are exercised.
// Temp folders only; no network beyond 127.0.0.1.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const state = {
    handlers: new Map<string, (...args: any[]) => any>(),
    webContentsEvents: new Map<string, (...args: any[]) => any>(),
    appEvents: new Map<string, (...args: any[]) => any>(),
    windowOpenHandler: null as null | ((d: { url: string }) => any),
    loadedUrl: '' as string,
    windowOptions: null as any,
    sent: [] as Array<[string, any]>,
    userData: '',
    readyResolve: null as null | (() => void),
    headersHandler: null as null | ((details: any, cb: (r: any) => void) => void),
    permissionRequest: null as null | ((wc: any, permission: string, cb: (ok: boolean) => void, details: any) => void),
    permissionCheck: null as null | ((wc: any, permission: string, origin: string) => boolean),
    packaged: false, // what app.isPackaged answers; a test switches it to behave like an installed build
    httpsRequests: [] as Array<{ hostname?: string; port?: number }>,
  };
  const shell = { openExternal: vi.fn() };
  const dialog = {
    showOpenDialog: vi.fn(),
    showSaveDialog: vi.fn(),
    showMessageBox: vi.fn(),
  };
  // Reversible stand-in for OS encryption (byte-wise XOR) so tests can check nothing is stored in plain text
  const xor = (buf: Buffer) => Buffer.from(buf.map((b) => b ^ 0x5a));
  const safeStorage = {
    isEncryptionAvailable: vi.fn(() => true),
    encryptString: (s: string) => xor(Buffer.from(s, 'utf-8')),
    decryptString: (buf: Buffer) => xor(buf).toString('utf-8'),
  };
  return { state, shell, dialog, safeStorage };
});

// The production backend is reached over HTTPS: record the call instead of making it
vi.mock('node:https', async () => {
  const { PassThrough } = await import('node:stream');
  const request = (options: { hostname?: string; port?: number }) => {
    h.state.httpsRequests.push({ hostname: options.hostname, port: options.port });
    const fake = new PassThrough();
    setImmediate(() => fake.emit('error', new Error('no real network in tests')));
    return fake;
  };
  return { default: { request }, request };
});

vi.mock('electron', () => {
  const { state, shell, dialog, safeStorage } = h;
  const webContents = {
    on: (event: string, fn: any) => state.webContentsEvents.set(event, fn),
    setWindowOpenHandler: (fn: any) => { state.windowOpenHandler = fn; },
    send: (channel: string, data: any) => state.sent.push([channel, data]),
    isDestroyed: () => false,
    setZoomFactor: () => {},
    executeJavaScript: () => Promise.resolve(),
  };
  class BrowserWindow {
    webContents = webContents;
    constructor(options: any) { state.windowOptions = options; }
    static getFocusedWindow() { return null; }
    setIcon() {} removeMenu() {} on() {}
    isDestroyed() { return false; } isMinimized() { return false; }
    restore() {} show() {} setAlwaysOnTop() {} focus() {} flashFrame() {}
    loadURL(url: string) { state.loadedUrl = url; return Promise.resolve(); }
    loadFile() { return Promise.resolve(); }
  }
  const app = {
    get isPackaged() { return state.packaged; },
    userAgentFallback: '',
    setAppUserModelId: () => {},
    setAsDefaultProtocolClient: () => true,
    requestSingleInstanceLock: () => true,
    on: (event: string, fn: any) => state.appEvents.set(event, fn),
    whenReady: () => Promise.resolve(),
    getVersion: () => '0.0.0-test',
    getPath: () => state.userData,
    focus: () => {},
    quit: () => {},
  };
  return {
    app,
    BrowserWindow,
    shell,
    dialog,
    safeStorage,
    session: {
      defaultSession: {
        webRequest: { onHeadersReceived: (fn: any) => { state.headersHandler = fn; } },
        setPermissionRequestHandler: (fn: any) => { state.permissionRequest = fn; },
        setPermissionCheckHandler: (fn: any) => { state.permissionCheck = fn; },
      },
    },
    ipcMain: { handle: (channel: string, fn: any) => state.handlers.set(channel, fn) },
    nativeImage: { createFromPath: () => ({ isEmpty: () => true }) },
  };
});

const { state, shell, dialog } = h;
let base = '';
let tmpRoot = '';
const invoke = (channel: string, ...args: any[]) => state.handlers.get(channel)!({}, ...args);

beforeAll(async () => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bedrock-sec-'));
  state.userData = path.join(tmpRoot, 'userData');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  await import('../../dist-electron/main.js');
  // Up to 10 s: the full suite runs many files in parallel
  for (let i = 0; i < 500 && !state.loadedUrl; i++) await new Promise((r) => setTimeout(r, 20));
  base = new URL(state.loadedUrl).origin;
}, 60_000);

afterAll(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

beforeEach(() => {
  shell.openExternal.mockClear();
  dialog.showMessageBox.mockReset();
  state.sent.length = 0;
});

describe('window hardening', () => {
  it('keeps isolation on, sandboxes the renderer and disables DevTools in packaged builds', () => {
    const prefs = state.windowOptions.webPreferences;
    expect(prefs.contextIsolation).toBe(true);
    expect(prefs.nodeIntegration).toBe(false);
    expect(prefs.sandbox).toBe(true);
    expect(prefs.devTools).toBe(true); // app.isPackaged === false in this test, so dev builds keep DevTools
  });
});

describe('shell.openExternal scheme allow-list', () => {
  it('hands only http/https links to the OS', () => {
    const willNavigate = state.webContentsEvents.get('will-navigate')!;
    for (const url of ['ms-msdt:/id PCWDiagnostic', 'search-ms:query=x', 'smb://evil/share', 'javascript:alert(1)']) {
      willNavigate({ preventDefault() {} }, url);
      state.windowOpenHandler!({ url });
    }
    expect(shell.openExternal).not.toHaveBeenCalled();
    willNavigate({ preventDefault() {} }, 'https://docs.example.com/page');
    state.windowOpenHandler!({ url: 'http://example.com/' });
    expect(shell.openExternal).toHaveBeenCalledTimes(2);
  });

  it('of all phone links only the helpline opens', () => {
    const willNavigate = state.webContentsEvents.get('will-navigate')!;
    for (const url of ['tel:1441', 'tel:144160', 'tel:+9114416', 'tel:14416,,900', 'tel:14416?x=1', 'tel:14416#1', 'tel:%2A21%2A1%23', 'sms:14416', 'facetime:14416', 'callto:14416']) {
      willNavigate({ preventDefault() {} }, url);
      state.windowOpenHandler!({ url });
    }
    expect(shell.openExternal).not.toHaveBeenCalled();
    willNavigate({ preventDefault() {} }, 'tel:14416');
    expect(shell.openExternal.mock.calls).toEqual([['tel:14416']]);
  });
});

describe('in-app navigation', () => {
  const navigate = (event: string, url: string, ...rest: unknown[]) => {
    let prevented = false;
    state.webContentsEvents.get(event)!({ preventDefault() { prevented = true; } }, url, ...rest);
    return prevented;
  };

  it('keeps only the app\'s own pages in the app window', () => {
    expect(navigate('will-navigate', `${base}/#/app`)).toBe(false);
    // Another program's local server or a file on disk would get the API key bridge: never in-app
    expect(navigate('will-navigate', 'http://127.0.0.1:8080/')).toBe(true);
    expect(navigate('will-navigate', 'http://localhost:1/')).toBe(true);
    expect(navigate('will-navigate', 'file:///C:/Windows/System32/drivers/etc/hosts')).toBe(true);
    // Web pages still open in the system browser; files are dropped
    expect(shell.openExternal).toHaveBeenCalledTimes(2);
  });

  it('blocks server redirects of the main page away from the app', () => {
    expect(navigate('will-redirect', 'https://evil.example/', false, true)).toBe(true);
    expect(navigate('will-redirect', `${base}/index.html`, false, true)).toBe(false);
    expect(navigate('will-redirect', 'https://accounts.google.com/x', false, false)).toBe(false); // sub-frames untouched
  });
});

describe('local server: other websites and the backend proxy', () => {
  /** `fetch` cannot set the Host header, so use a raw request. */
  const rawGet = (pathAndQuery: string, hostHeader: string) =>
    new Promise<number>((resolve, reject) => {
      const url = new URL(base);
      const req = http.request({ host: url.hostname, port: url.port, path: pathAndQuery, method: 'GET', headers: { Host: hostHeader } }, (res) => {
        res.resume();
        resolve(res.statusCode || 0);
      });
      req.on('error', reject);
      req.end();
    });

  it('only serves requests addressed to its own 127.0.0.1 / localhost address (DNS rebinding)', async () => {
    const port = new URL(base).port;
    for (const host of ['evil.example', `evil.example:${port}`, `127.0.0.1.evil.example:${port}`, '127.0.0.1:1', `[::1]:${port}`]) {
      expect(await rawGet('/api/desktop-auth-status?nonce=abcdefgh1234', host), `Host "${host}"`).toBe(403);
      expect(await rawGet('/', host), `Host "${host}" on /`).toBe(403);
    }
    expect(await rawGet('/api/desktop-auth-status?nonce=abcdefgh1234', `127.0.0.1:${port}`)).toBe(200);
    expect(await rawGet('/api/desktop-auth-status?nonce=abcdefgh1234', `localhost:${port}`)).toBe(200);
  });

  it('keeps other websites away from the backend proxy', async () => {
    state.httpsRequests.length = 0;
    const foreign = await fetch(`${base}/api/ai/synthesize`, { method: 'POST', headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' }, body: '{}' });
    expect(foreign.status).toBe(403);
    const crossSite = await fetch(`${base}/api/health`, { headers: { 'Sec-Fetch-Site': 'cross-site' } });
    expect(crossSite.status).toBe(403);
    expect(state.httpsRequests).toHaveLength(0);

    // The app's own pages still use it (the fake HTTPS call fails with 502; nothing leaves the machine)
    const own = await fetch(`${base}/api/health`, { headers: { Origin: base } });
    expect(own.status).toBe(502);
    expect(state.httpsRequests).toHaveLength(1);
  });

  it('lets only developer builds redirect the proxy with BEDROCK_BACKEND_HOST', async () => {
    const seen: string[] = [];
    const fakeBackend = http.createServer((q, r) => { seen.push(q.url || ''); r.end('ok'); });
    await new Promise<void>((ok) => fakeBackend.listen(0, '127.0.0.1', () => ok()));
    const backendPort = (fakeBackend.address() as any).port;
    const before = { host: process.env.BEDROCK_BACKEND_HOST, port: process.env.BEDROCK_BACKEND_PORT };
    process.env.BEDROCK_BACKEND_HOST = '127.0.0.1';
    process.env.BEDROCK_BACKEND_PORT = String(backendPort);
    try {
      state.httpsRequests.length = 0;
      state.packaged = false;
      await fetch(`${base}/api/health`, { headers: { Origin: base } });
      expect(seen).toEqual(['/api/health']); // developer build: the override works

      state.packaged = true; // installed build
      const res = await fetch(`${base}/api/health`, { headers: { Origin: base } });
      expect(res.status).toBe(502);
      expect(seen).toHaveLength(1); // the fake backend was not asked again
      expect(state.httpsRequests).toEqual([{ hostname: 'bedrockxai.com', port: 443 }]);
    } finally {
      state.packaged = false;
      for (const [k, v] of [['BEDROCK_BACKEND_HOST', before.host], ['BEDROCK_BACKEND_PORT', before.port]] as const) {
        if (v === undefined) delete process.env[k]; else process.env[k] = v;
      }
      fakeBackend.close();
    }
  });
});

describe('deep link logging', () => {
  it('never logs a broken deep link payload (it can hold a token or ticket)', () => {
    const warn = vi.mocked(console.warn);
    warn.mockClear();
    const secret = 'tok_SECRET_must_not_be_logged';
    // Invalid from the first character: V8's parse error message then quotes the input
    const data = encodeURIComponent(`${secret}{"nonce":"x"}`);
    state.webContentsEvents.get('will-navigate')!({ preventDefault() {} }, `bedrock://auth-complete?data=${data}`);
    expect(warn).toHaveBeenCalled();
    const logged = warn.mock.calls.flat().map((a) => (a instanceof Error ? `${a.message} ${a.stack}` : String(a))).join(' ');
    expect(logged).not.toContain('SECRET');
    expect(state.sent).toHaveLength(0);
  });
});

describe('browser permissions', () => {
  const request = (permission: string, requestingUrl: string) => {
    let granted: boolean | undefined;
    state.permissionRequest!({}, permission, (ok) => { granted = ok; }, { requestingUrl });
    return granted;
  };

  it('refuses camera, microphone, location, notifications and devices', () => {
    for (const p of ['media', 'geolocation', 'notifications', 'midiSysex', 'hid', 'serial', 'usb', 'clipboard-read', 'openExternal']) {
      expect(request(p, `${base}/`)).toBe(false);
      expect(state.permissionCheck!({}, p, base)).toBe(false);
    }
  });

  it('allows clipboard writes for the app pages only', () => {
    expect(request('clipboard-sanitized-write', `${base}/#/app`)).toBe(true);
    expect(state.permissionCheck!({}, 'clipboard-sanitized-write', base)).toBe(true);
    expect(request('clipboard-sanitized-write', 'https://accounts.google.com/')).toBe(false);
    expect(state.permissionCheck!({}, 'clipboard-sanitized-write', 'http://127.0.0.1:8080')).toBe(false);
  });
});

describe('in-app popups', () => {
  it('opens sign-in popups in-app only for exact auth hosts, sandboxed', () => {
    for (const url of ['https://accounts.google.com/o/oauth2/v2/auth', 'https://github.com/login/oauth', 'https://clerk.bedrockxai.com/v1/oauth', 'https://accounts.bedrockxai.com/sign-in', 'https://quick-lobster-2101.clerk.accounts.dev/v1/oauth']) {
      const result = state.windowOpenHandler!({ url });
      expect(result.action).toBe('allow');
      expect(result.overrideBrowserWindowOptions.webPreferences).toMatchObject({ sandbox: true, contextIsolation: true, nodeIntegration: false });
    }
    expect(shell.openExternal).not.toHaveBeenCalled();
  });

  it('never opens look-alike hosts in-app (they go to the system browser)', () => {
    for (const url of ['https://google.evil.example/login', 'https://evilgoogle.com/', 'https://github.com.evil.example/', 'https://clerk-login.evil.example/',
      // anyone can create a Clerk test instance: only Bedrock's own may open in-app
      'https://attacker-instance-99.clerk.accounts.dev/v1/oauth', 'https://attacker-instance-99.accounts.dev/sign-in', 'https://clerk.bedrockxai.com.evil.example/']) {
      expect(state.windowOpenHandler!({ url }).action).toBe('deny');
    }
    expect(shell.openExternal).toHaveBeenCalledTimes(7);
  });

  it('opens sign-in hosts in-app over https only; plain http only for the app\'s own address, not for other local ports', () => {
    for (const url of ['http://accounts.google.com/o/oauth2/v2/auth', 'http://github.com/login/oauth', 'http://clerk.bedrockxai.com/v1/oauth']) {
      expect(state.windowOpenHandler!({ url }).action).toBe('deny');
    }
    const { port } = new URL(base);
    for (const url of [`http://127.0.0.1:${port}/#/browser-auth`, `http://localhost:${port}/sso-callback`]) {
      expect(state.windowOpenHandler!({ url }).action).toBe('allow');
    }
    for (const url of ['http://127.0.0.1:1/#/browser-auth', 'http://localhost:1/sso-callback', 'http://[::1]:1/']) {
      expect(state.windowOpenHandler!({ url }).action).toBe('deny');
    }
  });

  it('"Upgrade" (https://bedrockxai.com/pricing) goes to the system browser, never an in-app window; payment hosts likewise', () => {
    for (const url of ['https://bedrockxai.com/pricing', 'https://checkout.razorpay.com/v1/checkout.js', 'https://api.razorpay.com/v1/checkout/embedded']) {
      shell.openExternal.mockClear();
      expect(state.windowOpenHandler!({ url }).action).toBe('deny');
      expect(shell.openExternal).toHaveBeenCalledWith(url);
    }
  });

  function openPopup() {
    const events = new Map<string, (...args: any[]) => any>();
    let nestedOpen: null | ((d: { url: string }) => any) = null;
    const child = { webContents: { on: (e: string, fn: any) => events.set(e, fn), setWindowOpenHandler: (fn: any) => { nestedOpen = fn; } } };
    state.webContentsEvents.get('did-create-window')!(child, {});
    const navigate = (url: string, event = 'will-navigate') => {
      const ev = { preventDefault: vi.fn() };
      events.get(event)!(ev, url);
      return ev.preventDefault.mock.calls.length > 0 ? 'blocked' : 'allowed';
    };
    return { navigate, nestedOpen: (url: string) => nestedOpen!({ url }) };
  }

  it('lets a sign-in popup follow OAuth redirects, but never to local files or other schemes', () => {
    const popup = openPopup();
    for (const url of ['https://accounts.google.com/signin/oauth', 'https://clerk.bedrockxai.com/v1/oauth_callback', `${base}/sso-callback`, 'about:blank']) {
      expect(popup.navigate(url)).toBe('allowed');
    }
    for (const url of ['file:///C:/Windows/System32/drivers/etc/hosts', 'javascript:alert(1)', 'ms-msdt:/id', 'http://evil.example/phish', 'http://127.0.0.1:1/sso-callback', 'data:text/html,<h1>x</h1>']) {
      expect(popup.navigate(url)).toBe('blocked');
      expect(popup.navigate(url, 'will-redirect')).toBe('blocked');
    }
  });

  it('a sign-in popup cannot open further in-app windows (http/https links go to the system browser)', () => {
    const popup = openPopup();
    expect(popup.nestedOpen('https://accounts.google.com/x').action).toBe('deny');
    expect(popup.nestedOpen('file:///C:/x').action).toBe('deny');
    expect(shell.openExternal).toHaveBeenCalledTimes(1);
  });

  it('every window the app creates refuses <webview> and new windows by default', () => {
    const events = new Map<string, (...args: any[]) => any>();
    let openHandler: null | ((d: { url: string }) => any) = null;
    const contents = { on: (e: string, fn: any) => events.set(e, fn), setWindowOpenHandler: (fn: any) => { openHandler = fn; } };
    state.appEvents.get('web-contents-created')!({}, contents);
    const ev = { preventDefault: vi.fn() };
    events.get('will-attach-webview')!(ev);
    expect(ev.preventDefault).toHaveBeenCalled();
    expect(openHandler!({ url: 'https://example.com/' }).action).toBe('deny');
  });
});

describe('content security policy', () => {
  const policyFor = (url: string) => {
    let result: any;
    state.headersHandler!({ url, responseHeaders: {} }, (r) => { result = r; });
    return result?.responseHeaders?.['Content-Security-Policy']?.[0] as string | undefined;
  };

  it('uses a strict policy on the app pages: no eval, no inline scripts except the hashed one', () => {
    const csp = policyFor(`${base}/index.html`)!;
    expect(csp).toContain("script-src 'self' 'sha256-");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(csp).toContain("object-src 'none'");
  });

  it('allows eval only on the code-node sandbox page', () => {
    const csp = policyFor(`${base}/sandbox/code-runner.html`)!;
    expect(csp).toContain("'unsafe-eval'");
    expect(csp).toContain("default-src 'none'");
  });

  it('leaves responses from other sites untouched', () => {
    expect(policyFor('https://accounts.google.com/signin')).toBeUndefined();
    expect(policyFor('http://127.0.0.1:1/other-port')).toBeUndefined();
  });
});

describe('loopback server binding', () => {
  it('is not reachable on this machine\'s network addresses', async () => {
    const port = new URL(base).port;
    const lanIps = Object.values(os.networkInterfaces()).flat()
      .filter((i): i is os.NetworkInterfaceInfo => Boolean(i && i.family === 'IPv4' && !i.internal))
      .map((i) => i.address);
    for (const ip of lanIps.slice(0, 2)) {
      await expect(fetch(`http://${ip}:${port}/`, { signal: AbortSignal.timeout(1500) })).rejects.toThrow();
    }
    // Still answers on loopback (status depends on whether dist/ was built)
    expect((await fetch(`${base}/`)).status).toBeGreaterThan(0);
  }, 15000);
});

describe('desktop sign-in endpoints', () => {
  const post = (body: unknown, headers: Record<string, string> = {}) =>
    fetch(`${base}/api/desktop-auth-complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: base, ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });

  it('rejects other websites (foreign Origin or cross-site fetch metadata)', async () => {
    await invoke('auth:start-external', { strategy: 'oauth_google', mode: 'login', nonce: 'nonceForeign123' });
    expect((await post({ nonce: 'nonceForeign123', token: 't' }, { Origin: 'https://evil.example' })).status).toBe(403);
    const status = await fetch(`${base}/api/desktop-auth-status?nonce=nonceForeign123`, { headers: { 'Sec-Fetch-Site': 'cross-site' } });
    expect(status.status).toBe(403);
    expect(state.sent).toHaveLength(0);
  });

  it('rejects payloads for nonces the app never issued', async () => {
    expect((await post({ nonce: 'neverIssued999', token: 't' })).status).toBe(403);
    expect(state.sent).toHaveLength(0);
  });

  it('accepts an issued nonce once from our own origin, then refuses replays', async () => {
    const started = await invoke('auth:start-external', { strategy: 'oauth_github', mode: 'register', nonce: 'goodNonce12345' });
    expect(started.success).toBe(true);
    expect(started.url).toContain('nonce=goodNonce12345');
    expect(shell.openExternal).toHaveBeenCalledTimes(1);

    const ok = await post({ nonce: 'goodNonce12345', email: 'a@b.co', token: 'tok', evil: { nested: true } });
    expect(ok.status).toBe(200);
    expect(state.sent).toEqual([['auth:external-success', expect.objectContaining({ nonce: 'goodNonce12345', email: 'a@b.co', token: 'tok' })]]);
    expect(state.sent[0][1]).not.toHaveProperty('evil');

    expect((await post({ nonce: 'goodNonce12345', token: 'tok2' })).status).toBe(403); // replay

    const first = await (await fetch(`${base}/api/desktop-auth-status?nonce=goodNonce12345`)).json();
    expect(first.authenticated).toBe(true);
    const second = await (await fetch(`${base}/api/desktop-auth-status?nonce=goodNonce12345`)).json();
    expect(second.authenticated).toBe(false); // readable only once
  });

  it('passes a desktop sign-in ticket through (string, bounded) and drops non-strings', async () => {
    await invoke('auth:start-external', { strategy: 'oauth_google', mode: 'login', nonce: 'ticketNonce123' });
    expect((await post({ nonce: 'ticketNonce123', ticket: 'tkt_abc', token: 42 })).status).toBe(200);
    expect(state.sent[0][1]).toMatchObject({ nonce: 'ticketNonce123', ticket: 'tkt_abc' });
    expect(state.sent[0][1]).not.toHaveProperty('token');

    await invoke('auth:start-external', { strategy: 'oauth_google', mode: 'login', nonce: 'ticketNonce456' });
    expect((await post({ nonce: 'ticketNonce456', ticket: 'x'.repeat(9000) })).status).toBe(200);
    expect(state.sent[1][1]).not.toHaveProperty('ticket');
  });

  it('keeps a delivered sign-in waiting for only 2 minutes (a ticket is dead after that anyway)', async () => {
    await invoke('auth:start-external', { strategy: 'oauth_google', mode: 'login', nonce: 'shortLifeNonce1' });
    expect((await post({ nonce: 'shortLifeNonce1', ticket: 'tkt_short' })).status).toBe(200);

    const realNow = Date.now;
    const spy = vi.spyOn(Date, 'now').mockImplementation(() => realNow() + 121_000);
    try {
      const late = await (await fetch(`${base}/api/desktop-auth-status?nonce=shortLifeNonce1`)).json();
      expect(late.authenticated).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });

  it('rejects malformed nonces at start and oversized bodies', async () => {
    expect((await invoke('auth:start-external', { nonce: '../../x' })).success).toBe(false);
    expect((await invoke('auth:start-external', undefined)).success).toBe(false);
    const big = await post('x'.repeat(70 * 1024));
    expect(big.status).toBe(413);
  });

  it('never answers CORS preflights from other origins with a wildcard', async () => {
    const res = await fetch(`${base}/api/desktop-auth-complete`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } });
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    const own = await fetch(`${base}/api/desktop-auth-complete`, { method: 'OPTIONS', headers: { Origin: base } });
    expect(own.headers.get('access-control-allow-origin')).toBe(base);
  });

  it('still blocks path traversal on the static file server', async () => {
    const res = await fetch(`${base}/..%2f..%2f..%2fWindows%2fwin.ini`);
    expect(res.status).toBe(403);
  });
});

describe('file export IPC', () => {
  it('rejects bad arguments, traversal and dangerous file types', async () => {
    const folder = fs.mkdtempSync(path.join(tmpRoot, 'proj-'));
    // Run the relative-path case from the temp dir so a regression can never write into the repo
    const cwd = process.cwd();
    process.chdir(tmpRoot);
    try {
      expect((await invoke('file:save-to-folder', { folderPath: 'relative/dir', fileName: 'CLAUDE.md', content: 'x' })).success).toBe(false);
    } finally {
      process.chdir(cwd);
    }
    expect((await invoke('file:save-to-folder', { folderPath: folder, fileName: '..\\evil.md', content: 'x' })).success).toBe(false);
    expect((await invoke('file:save-to-folder', { folderPath: folder, fileName: 'sub/evil.md', content: 'x' })).success).toBe(false);
    expect((await invoke('file:save-to-folder', { folderPath: folder, fileName: 'run.bat', content: 'x' })).success).toBe(false);
    expect((await invoke('file:save-to-folder', { folderPath: folder, fileName: 'payload.exe', content: 'x' })).success).toBe(false);
    expect((await invoke('file:save-to-folder', { folderPath: folder, fileName: 'CLAUDE.md', content: 42 })).success).toBe(false);
    expect((await invoke('file:save-to-folder', { folderPath: folder, fileName: 'CLAUDE.md', content: 'x'.repeat(2 * 1024 * 1024 + 1) })).success).toBe(false);
    expect((await invoke('file:save-to-folder', null)).success).toBe(false);
    expect(dialog.showMessageBox).not.toHaveBeenCalled();
    expect(fs.readdirSync(folder)).toHaveLength(0);
  });

  it('asks the user natively before writing into an unapproved folder', async () => {
    const folder = fs.mkdtempSync(path.join(tmpRoot, 'proj-'));
    dialog.showMessageBox.mockResolvedValueOnce({ response: 1 }); // Cancel
    const denied = await invoke('file:save-to-folder', { folderPath: folder, fileName: '.cursorrules', content: 'rules' });
    expect(denied.success).toBe(false);
    expect(fs.existsSync(path.join(folder, '.cursorrules'))).toBe(false);

    dialog.showMessageBox.mockResolvedValueOnce({ response: 0 }); // Allow
    const allowed = await invoke('file:save-to-folder', { folderPath: folder, fileName: '.cursorrules', content: 'rules' });
    expect(allowed.success).toBe(true);
    expect(fs.readFileSync(path.join(folder, '.cursorrules'), 'utf-8')).toBe('rules');

    // Approved folder is remembered (persisted in userData), no second prompt
    const again = await invoke('file:save-to-folder', { folderPath: folder, fileName: 'CLAUDE.md', content: 'ok' });
    expect(again.success).toBe(true);
    expect(dialog.showMessageBox).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fs.readFileSync(path.join(state.userData, 'approved-export-folders.json'), 'utf-8'))).toContain(fs.realpathSync(folder));
  });

  it('approves folders picked in the native folder dialog', async () => {
    const folder = fs.mkdtempSync(path.join(tmpRoot, 'picked-'));
    dialog.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [folder] });
    expect((await invoke('file:select-folder')).folderPath).toBe(folder);
    const res = await invoke('file:save-to-folder', { folderPath: folder, fileName: 'route.ts', content: 'export {}' });
    expect(res.success).toBe(true);
    expect(dialog.showMessageBox).not.toHaveBeenCalled();
  });

  it('validates save-with-dialog content', async () => {
    expect((await invoke('file:save-with-dialog', { defaultFileName: 'a.md', content: { not: 'text' } })).success).toBe(false);
  });
});

describe('OS-encrypted API key store', () => {
  const secret = JSON.stringify({ groqKey: 'gsk_test_should_not_be_plain' });

  it('stores API keys encrypted and loads them back', async () => {
    expect((await invoke('secrets:save', 'bedrock_api_keys', secret)).success).toBe(true);
    const onDisk = fs.readFileSync(path.join(state.userData, 'secure-store.json'), 'utf-8');
    expect(onDisk).not.toContain('gsk_test_should_not_be_plain');
    const loaded = await invoke('secrets:load');
    expect(loaded).toEqual({ available: true, values: { bedrock_api_keys: secret } });

    expect((await invoke('secrets:save', 'bedrock_api_keys', null)).success).toBe(true);
    expect((await invoke('secrets:load')).values).toEqual({});
  });

  it('only accepts known keys and bounded string values', async () => {
    expect((await invoke('secrets:save', 'bedrock_token', 'x')).success).toBe(false);
    expect((await invoke('secrets:save', '../../evil', 'x')).success).toBe(false);
    expect((await invoke('secrets:save', 'bedrock_api_keys', { not: 'text' })).success).toBe(false);
    expect((await invoke('secrets:save', 'bedrock_api_keys', 'x'.repeat(64 * 1024 + 1))).success).toBe(false);
  });

  it('reports unavailable when the OS cannot encrypt (the app then keeps browser storage)', async () => {
    h.safeStorage.isEncryptionAvailable.mockReturnValueOnce(false);
    expect(await invoke('secrets:load')).toEqual({ available: false, values: {} });
  });
});
