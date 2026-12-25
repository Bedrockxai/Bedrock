import * as z from 'zod/mini';
import { browser } from 'wxt/browser';
import { Account } from '../api/schemas';
import { item } from './items';

/** `since`: when the person signed in here. Renewing the tokens does not change it. */
const SignedIn = z.extend(Account, { since: z.number() });
export type SignedIn = z.infer<typeof SignedIn>;

/** Null: nobody is signed in. The tokens are kept elsewhere (src/auth/session.ts). */
export const account = item<SignedIn | null>('local', 'local.account', z.nullable(SignedIn), () => null);

/** Signing in ends in a tab of the website and signing out in the settings, so every open page listens. */
export function onAccount(changed: (next: SignedIn | null) => void): () => void {
  const listener = (changes: Record<string, { newValue?: unknown }>, area: string) => {
    const change = area === 'local' ? changes[account.key] : undefined;
    if (change) changed(SignedIn.safeParse(change.newValue).data ?? null);
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
