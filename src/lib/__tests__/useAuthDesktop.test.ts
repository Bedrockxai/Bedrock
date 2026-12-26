import { afterEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const clerkState = vi.hoisted(() => ({
  userId: null as string | null,
  isLoaded: true,
  user: null as any,
  signOut: vi.fn(async () => {}),
}));

vi.mock('@clerk/react', () => ({
  useAuth: () => ({
    userId: clerkState.userId,
    isLoaded: clerkState.isLoaded,
    signOut: clerkState.signOut,
  }),
  useUser: () => ({ user: clerkState.user }),
  useClerk: () => ({ signOut: clerkState.signOut }),
}));

import { useAuth, SEVEN_DAYS_MS } from '../useAuth';

function base64UrlEncode(obj: Record<string, unknown>): string {
  const json = JSON.stringify(obj);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function makeJwt(expSeconds: number): string {
  return `${base64UrlEncode({ alg: 'RS256', typ: 'JWT' })}.${base64UrlEncode({ sub: 'user_test123', exp: expSeconds })}.sig`;
}

function setupStorage(initial: Record<string, string> = {}, options: { desktop?: boolean } = {}) {
  const local = new Map<string, string>(Object.entries(initial));
  const sess = new Map<string, string>();
  const storage = {
    getItem: (k: string) => local.get(k) ?? null,
    setItem: (k: string, v: string) => void local.set(k, String(v)),
    removeItem: (k: string) => void local.delete(k),
    clear: () => void local.clear(),
  };
  const sessionMock = {
    getItem: (k: string) => sess.get(k) ?? null,
    setItem: (k: string, v: string) => void sess.set(k, String(v)),
    removeItem: (k: string) => void sess.delete(k),
    clear: () => void sess.clear(),
  };

  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('sessionStorage', sessionMock);
  vi.stubGlobal('window', {
    localStorage: storage,
    sessionStorage: sessionMock,
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
    ...(options.desktop ? { IS_ELECTRON: true, isDesktopApp: true } : {}),
    location: { origin: options.desktop ? 'http://127.0.0.1:24123' : 'https://bedrockxai.com' },
  });
  vi.stubGlobal('document', {
    visibilityState: 'visible',
    addEventListener: () => {},
    removeEventListener: () => {},
  });
  vi.stubGlobal('navigator', {
    userAgent: options.desktop ? 'Mozilla/5.0 Electron/43' : 'Mozilla/5.0 Chrome/140',
  });

  return { local, sess };
}

function renderUseAuth(): ReturnType<typeof useAuth> {
  let result!: ReturnType<typeof useAuth>;
  function Probe() {
    result = useAuth();
    return null;
  }
  renderToStaticMarkup(React.createElement(Probe));
  return result;
}

describe('useAuth desktop restart and logout cleanup (OPEN-0219)', () => {
  afterEach(() => {
    clerkState.userId = null;
    clerkState.isLoaded = true;
    clerkState.user = null;
    clerkState.signOut.mockClear();
    vi.unstubAllGlobals();
  });

  it('deletes bedrock_token and legacy bedrock_auth_token on logout', async () => {
    clerkState.userId = 'user_abc';
    const { local } = setupStorage(
      {
        bedrock_auth_session: JSON.stringify({
          isLoggedIn: true,
          email: 'a@bedrock.test',
          lastActiveAt: Date.now(),
        }),
        bedrock_token: makeJwt(Math.floor(Date.now() / 1000) + 60),
        bedrock_auth_token: 'legacy-token',
        bedrock_auth_event: '123',
        bedrock_active_user_id: 'user_abc',
      },
      { desktop: true }
    );

    const auth = renderUseAuth();
    expect(auth.isLoggedIn).toBe(true);

    await auth.logout();

    expect(local.has('bedrock_auth_session')).toBe(false);
    expect(local.has('bedrock_token')).toBe(false);
    expect(local.has('bedrock_auth_token')).toBe(false);
    expect(local.has('bedrock_auth_event')).toBe(false);
    expect(local.has('bedrock_active_user_id')).toBe(false);
  });

  it('deletes bedrock_token when the 7-day local session is already expired', () => {
    clerkState.userId = 'user_abc';
    const { local } = setupStorage(
      {
        bedrock_auth_session: JSON.stringify({
          isLoggedIn: true,
          email: 'a@bedrock.test',
          lastActiveAt: Date.now() - SEVEN_DAYS_MS - 10_000,
        }),
        bedrock_token: makeJwt(Math.floor(Date.now() / 1000) + 60),
        bedrock_auth_token: 'legacy-token',
      },
      { desktop: true }
    );

    renderUseAuth();

    expect(local.has('bedrock_auth_session')).toBe(false);
    expect(local.has('bedrock_token')).toBe(false);
    expect(local.has('bedrock_auth_token')).toBe(false);
  });

  it('reports signed out on desktop when bedrock_auth_session is present but Clerk has no session and no valid token exists', () => {
    clerkState.userId = null;
    clerkState.isLoaded = true;
    setupStorage(
      {
        bedrock_auth_session: JSON.stringify({
          isLoggedIn: true,
          email: 'a@bedrock.test',
          lastActiveAt: Date.now(),
        }),
      },
      { desktop: true }
    );

    const auth = renderUseAuth();
    expect(auth.isLoggedIn).toBe(false);
  });

  it('reports signed out and clears expired bedrock_token when Clerk has no session on desktop restart', () => {
    clerkState.userId = null;
    clerkState.isLoaded = true;
    const { local } = setupStorage(
      {
        bedrock_auth_session: JSON.stringify({
          isLoggedIn: true,
          email: 'a@bedrock.test',
          lastActiveAt: Date.now(),
        }),
        bedrock_token: makeJwt(Math.floor(Date.now() / 1000) - 30),
      },
      { desktop: true }
    );

    const auth = renderUseAuth();
    expect(auth.isLoggedIn).toBe(false);
    expect(local.has('bedrock_token')).toBe(false);
  });

  it('allows immediate desktop OAuth handoff with an unexpired bedrock_token and cleans up cleanly on logout', async () => {
    clerkState.userId = null;
    clerkState.isLoaded = true;
    const futureJwt = makeJwt(Math.floor(Date.now() / 1000) + 60);
    const { local } = setupStorage({}, { desktop: true });

    const before = renderUseAuth();
    expect(before.isLoggedIn).toBe(false);

    local.set('bedrock_token', futureJwt);
    await before.login('a@bedrock.test', undefined, 'Atharva', 'login');

    const after = renderUseAuth();
    expect(after.isLoggedIn).toBe(true);

    await after.logout();
    const afterLogout = renderUseAuth();
    expect(afterLogout.isLoggedIn).toBe(false);
    expect(local.has('bedrock_token')).toBe(false);
  });

  it('keeps active Clerk users signed in on desktop and web unless 7-day inactivity elapsed', () => {
    clerkState.userId = 'user_active';
    clerkState.isLoaded = true;
    setupStorage(
      {
        bedrock_auth_session: JSON.stringify({
          isLoggedIn: true,
          email: 'a@bedrock.test',
          lastActiveAt: Date.now(),
        }),
      },
      { desktop: true }
    );
    expect(renderUseAuth().isLoggedIn).toBe(true);

    setupStorage({}, { desktop: false });
    expect(renderUseAuth().isLoggedIn).toBe(true);
  });

  it('does not treat malformed bedrock_token or loading Clerk state with stale bedrock_auth_session as signed in', () => {
    clerkState.userId = null;
    clerkState.isLoaded = false;
    setupStorage(
      {
        bedrock_auth_session: JSON.stringify({
          isLoggedIn: true,
          email: 'a@bedrock.test',
          lastActiveAt: Date.now(),
        }),
        bedrock_token: 'not-a-valid-jwt',
      },
      { desktop: true }
    );

    expect(renderUseAuth().isLoggedIn).toBe(false);
  });

  it('drops external OAuth session after an app restart when the 60s bedrock_token has expired', async () => {
    clerkState.userId = null;
    clerkState.isLoaded = true;
    const nowSec = Math.floor(Date.now() / 1000);
    const { local } = setupStorage(
      {
        bedrock_auth_session: JSON.stringify({
          isLoggedIn: true,
          email: 'a@bedrock.test',
          lastActiveAt: Date.now(),
        }),
        bedrock_token: makeJwt(nowSec + 60),
      },
      { desktop: true }
    );

    // Same runtime window right after OAuth
    const auth = renderUseAuth();
    await auth.login('a@bedrock.test', undefined, 'Atharva', 'login');
    expect(renderUseAuth().isLoggedIn).toBe(true);

    // Simulate closing and restarting desktop app later (module reloaded, token expired, no Clerk session)
    vi.resetModules();
    local.set('bedrock_token', makeJwt(nowSec - 120));
    const freshMod = await import('../useAuth');
    let restartedAuth!: ReturnType<typeof freshMod.useAuth>;
    function RestartProbe() {
      restartedAuth = freshMod.useAuth();
      return null;
    }
    renderToStaticMarkup(React.createElement(RestartProbe));
    expect(restartedAuth.isLoggedIn).toBe(false);
    expect(local.has('bedrock_token')).toBe(false);
  });
});
