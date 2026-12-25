import type * as z from 'zod/mini';
import { ApiError, Cancelled, errorFrom } from './errors';

export interface ClientOptions {
  /** From the build, never from a page or a message. */
  origin: string;
  version: string;
  /** Null when nobody is signed in. `refused`: the server did not take this one, so another one is needed. */
  token(refused?: string): Promise<string | null>;
  fetch?: typeof fetch;
  online?: () => boolean;
}

export interface Call {
  signal: AbortSignal;
  timeoutMs: number;
  /** Send it a second time after a refused token. Never for writing: that must not run twice by itself. */
  repeat?: boolean;
}

export interface Stream {
  body: ReadableStream<Uint8Array>;
  signal: AbortSignal;
  /** Tells what a failed read means. */
  explain(error: unknown): Error;
}

export interface Client {
  json<T>(method: 'GET' | 'POST' | 'DELETE', path: string, body: unknown, schema: z.ZodMiniType<T>, call: Call): Promise<T>;
  stream(path: string, body: unknown, call: Call): Promise<Stream>;
}

export function createClient(options: ClientOptions): Client {
  const online = options.online ?? (() => navigator.onLine);
  const load = options.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));

  /** Every request goes through here, so they all have the same rules. */
  async function open(method: string, path: string, body: unknown, accept: string, call: Call) {
    const timeout = AbortSignal.timeout(call.timeoutMs);
    const signal = AbortSignal.any([call.signal, timeout]);
    const explain = (error: unknown): Error => {
      if (call.signal.aborted) return new Cancelled();
      if (timeout.aborted) return new ApiError('TIMEOUT');
      if (error instanceof ApiError) return error;
      // The browser says only that the connection failed. Whether there is one at all is known separately
      return new ApiError(online() ? 'SERVER_DOWN' : 'OFFLINE');
    };
    if (!online()) throw new ApiError('OFFLINE');

    const send = (token: string | null) =>
      load(options.origin + path, {
        method,
        headers: {
          Accept: accept,
          'X-Bedrock-Client': `extension/${options.version}`,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal,
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
      });
    try {
      const token = await options.token();
      let response = await send(token);
      if (response.status === 401 && token !== null) {
        // A new token in any case, so that the next try works
        const next = await options.token(token);
        if (next !== null && !call.repeat) throw new ApiError('UNKNOWN');
        if (next !== null) response = await send(next);
      }
      if (response.ok) return { response, signal, explain };
      const text = await response.text();
      throw errorFrom(response.status, readJson(text), (name) => response.headers.get(name));
    } catch (error) {
      throw isAnswer(error) ? error : explain(error);
    }
  }

  return {
    async json(method, path, body, schema, call) {
      const { response, explain } = await open(method, path, body, 'application/json', call);
      const text = await response.text().catch((error: unknown) => {
        throw explain(error);
      });
      const parsed = schema.safeParse(readJson(text));
      if (!parsed.success) throw new ApiError('BAD_RESPONSE');
      return parsed.data;
    },
    async stream(path, body, call) {
      const { response, signal, explain } = await open('POST', path, body, 'text/event-stream', call);
      if (!response.body || !response.headers.get('content-type')?.includes('text/event-stream')) throw new ApiError('BAD_RESPONSE');
      return { body: response.body, signal, explain };
    },
  };
}

/** The server has answered, so this is not a broken connection. */
const isAnswer = (error: unknown): boolean => error instanceof Error && (error.name === 'ApiError' || error.name === 'RefusedError');

/** Undefined when it is not JSON, for example the sign-in page of a Wi-Fi network. */
export function readJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    console.debug('Not JSON', error instanceof Error ? error.name : error);
    return undefined;
  }
}
