import * as z from 'zod/mini';
import { browser } from 'wxt/browser';
import { createClient, type Client } from '../api/client';
import { ApiError } from '../api/errors';
import { endSession, renewSession, type Session } from '../api/session';
import { API_ORIGIN } from '../config';
import { now } from '../lib/clock';
import { account } from '../storage/account';
import { item } from '../storage/items';
import { withRoom } from '../storage/recent';

/**
 * The tokens of the person who is signed in. Only the background uses this file. Scripts in pages cannot ask for a token
 * (src/messaging/receive.ts), and no token is ever written into a log or an address.
 */
const Access = z.object({ token: z.string(), until: z.number() });
/** Gone when the browser closes. */
const access = item<z.infer<typeof Access> | null>('session', 'session.token', z.nullable(Access), () => null);
/** Stays, so that nobody has to sign in every morning. It is not encrypted there (docs/ADR-001-sign-in.md). */
const refresh = item<string | null>('local', 'local.refresh', z.nullable(z.string()), () => null);

/** Renewed this long before the end, so that a token does not run out on its way. */
const SPARE_MS = 20_000;

/** For everything about signing in. These requests carry what they need in the body. */
export const authClient = (): Client => createClient({ origin: API_ORIGIN, version: browser.runtime.getManifest().version, token: () => Promise.resolve(null) });

/** `since`: when the person signed in. */
export async function keep(session: Session, since: number): Promise<void> {
  await access.set({ token: session.accessToken, until: now() + session.expiresInSeconds * 1000 });
  // The old one is worth nothing any more. If the new one did not fit, the person would be signed out
  await withRoom(() => refresh.set(session.refreshToken));
  await withRoom(() => account.set({ ...session.account, since }));
}

const forget = () => Promise.all([access.remove(), refresh.remove(), account.remove()]);

let renewing: Promise<string | null> | null = null;

/** A token that is still good, or null when nobody is signed in. `refused`: the server did not take this one. */
export async function accessToken(refused?: string): Promise<string | null> {
  const current = await access.get();
  if (current && current.token !== refused && current.until - now() > SPARE_MS) return current.token;
  // Requests at the same time share one renewal, because a refresh token works only once
  renewing ??= renew().finally(() => {
    renewing = null;
  });
  return renewing;
}

async function renew(): Promise<string | null> {
  const key = await refresh.get();
  if (!key) return null;
  try {
    const session = await renewSession(authClient(), key);
    // The person has signed out while the server was answering
    if ((await refresh.get()) !== key) return null;
    await keep(session, (await account.get())?.since ?? now());
    return session.accessToken;
  } catch (error) {
    // Only when the server says so. Without a network the person stays signed in
    if (error instanceof ApiError && error.code === 'SIGNED_OUT') await forget();
    throw error;
  }
}

/** Forgets the account on this device first, then tells the server. False: the server could not be told. */
export async function signOut(): Promise<boolean> {
  const key = await refresh.get();
  await forget();
  if (!key) return true;
  try {
    await endSession(authClient(), key);
    return true;
  } catch (error) {
    console.warn('The session on the server could not be ended', error instanceof Error ? error.message : typeof error);
    return false;
  }
}
