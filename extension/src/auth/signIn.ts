import * as z from 'zod/mini';
import { browser } from 'wxt/browser';
import { exchangeCode } from '../api/session';
import { CONNECT_PAGE } from '../config';
import { now } from '../lib/clock';
import { item } from '../storage/items';
import { authClient, keep } from './session';

/** Time to sign in on the website. */
const LIFE_MS = 5 * 60_000;

const base64url = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const random = (): string => base64url(crypto.getRandomValues(new Uint8Array(32)));

/** A sign-in that was started here. A code that comes without one is not for us. */
const Waiting = z.object({ state: z.string(), verifier: z.string(), at: z.number() });
type Waiting = z.infer<typeof Waiting>;
const fresh = (): Waiting => ({ state: random(), verifier: random(), at: now() });
/** When none is stored, this gives a new one, which no code can belong to. */
const waiting = item<Waiting>('session', 'session.connect', Waiting, fresh);

/** What the website may know about the verifier (RFC 7636, S256). */
export const challengeOf = async (verifier: string): Promise<string> => base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));

/** Our script on the connect page. It is only there while a sign-in is waiting. */
const SCRIPT = 'connect';
const isWatching = async () => (await browser.scripting.getRegisteredContentScripts({ ids: [SCRIPT] })).length > 0;

async function watch(): Promise<void> {
  if (await isWatching()) return;
  const { protocol, hostname, pathname } = new URL(CONNECT_PAGE);
  await browser.scripting.registerContentScripts([
    { id: SCRIPT, js: ['content-scripts/connect.js'], matches: [`${protocol}//${hostname}${pathname}*`], runAt: 'document_start', persistAcrossSessions: false },
  ]);
}

/** Starts a sign-in and returns the page where the person says yes. Pressed again, the page that is open already stays good. */
export async function startSignIn(): Promise<string> {
  await watch();
  const { state, verifier } = await waiting.update((old) => (now() - old.at < LIFE_MS ? { ...old, at: now() } : fresh()));
  return `${CONNECT_PAGE}?state=${state}&challenge=${await challengeOf(verifier)}`;
}

/** Ends the waiting. Only the first one with the right state gets what is needed for the exchange. */
async function take(state: string): Promise<Waiting | null> {
  const mine = await waiting.take((value) => value.state === state);
  if (mine && (await isWatching())) await browser.scripting.unregisterContentScripts({ ids: [SCRIPT] });
  return mine && now() - mine.at < LIFE_MS ? mine : null;
}

/** The website has handed over a code. True: the person is signed in. */
export async function finishSignIn(code: string, state: string): Promise<boolean> {
  const mine = await take(state);
  if (!mine) return false;
  try {
    await keep(await exchangeCode(authClient(), { code, verifier: mine.verifier, browser: import.meta.env.BROWSER }), now());
    return true;
  } catch (error) {
    console.warn('Signing in did not work', error instanceof Error ? error.message : typeof error);
    return false;
  }
}

export const cancelSignIn = async (state: string): Promise<void> => {
  await take(state);
};
