import * as z from 'zod/mini';
import type { Client } from './client';
import { Account } from './schemas';

/** docs/BACKEND_REQUESTS.md, EXT-REQ-01. Codes and tokens are always in the body, never in the address. */
const post = <T>(client: Client, action: string, body: object, schema: z.ZodMiniType<T>): Promise<T> =>
  client.json('POST', `/api/user/profile?action=extension-${action}`, body, schema, { signal: new AbortController().signal, timeoutMs: 15_000 });

const Session = z.object({
  /** Good for a few minutes. */
  accessToken: z.string().check(z.minLength(16), z.maxLength(8192)),
  expiresInSeconds: z.number().check(z.positive(), z.maximum(86_400)),
  /** Good for one renewal. */
  refreshToken: z.string().check(z.minLength(16), z.maxLength(1024)),
  account: Account,
});
export type Session = z.infer<typeof Session>;

/** Swaps the one-time code of the website for a session of this extension. */
export const exchangeCode = (client: Client, body: { code: string; verifier: string; browser: string }): Promise<Session> => post(client, 'exchange', body, Session);

/** Fails with `SIGNED_OUT` when the session was ended on the website. */
export const renewSession = (client: Client, refreshToken: string): Promise<Session> => post(client, 'refresh', { refreshToken }, Session);

export const endSession = (client: Client, refreshToken: string) => post(client, 'disconnect', { refreshToken }, z.object({ ok: z.literal(true) }));
