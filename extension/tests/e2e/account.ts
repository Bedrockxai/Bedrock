import { createHash, randomBytes } from 'node:crypto';
import type { IncomingMessage } from 'node:http';

/**
 * A stand-in for the part of Bedrock that is not there yet: the page of the website for connecting the extension, the
 * four actions behind it, and the prompts in the account. It keeps to docs/BACKEND_REQUESTS.md, EXT-REQ-01.
 */
export const PERSON = { email: 'sam@example.com', plan: 'Free' };
/** Always good, and with a short list of prompts. For pictures and for looking at screens. */
export const SAMPLE_TOKEN = 'a-token-that-is-always-good';

interface Saved {
  id: string;
  title: string;
  targetType: string;
  updatedAt: string;
  fullContent: string;
}
/** One browser that is connected to the account. */
interface Connection {
  refresh: string;
  /** The one before. An answer can get lost, so it is good for another 30 seconds. After that, using it ends everything. */
  before: { token: string; until: number } | null;
  access: Map<string, number>;
  prompts: Saved[];
}
export type Answer = [status: number, body: object];

const secret = () => randomBytes(32).toString('base64url');
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const HOUR = 3_600_000;

const NAMED = [
  ['Plant care app with reminders', 'coding_agent', 5],
  ['Poster for a jazz festival', 'image_generation', 30],
  ['Booking calendar for a music teacher', 'no_code', 200],
  ['Logo and signs for a barber shop', 'freelancer_brief', 700],
] as const;
const saved = (count: number, now: number): Saved[] =>
  Array.from({ length: count }, (_, i) => {
    const [title, targetType, hours] = NAMED[i] ?? [`Older prompt ${i + 1}`, 'coding_agent', 1000 + i];
    return { id: `prompt-${i + 1}`, title, targetType, updatedAt: new Date(now - hours * HOUR).toISOString(), fullContent: `# ${title}\n\nEverything about it.` };
  });

const codes = new Map<string, { challenge: string; until: number }>();
const connections = new Set<Connection>();
// The day in the pictures (tests/e2e/pictures.ts)
connections.add({ refresh: secret(), before: null, access: new Map([[SAMPLE_TOKEN, Infinity]]), prompts: saved(NAMED.length, Date.parse('2026-12-25T15:30:00')) });

function session(connection: Connection): Answer {
  const accessToken = secret();
  connection.access.set(accessToken, Date.now() + 600_000);
  return [200, { accessToken, expiresInSeconds: 600, refreshToken: connection.refresh, account: PERSON }];
}

/** The connection this request belongs to. The server takes a token that is too old for no token at all. */
export function personOf(req: IncomingMessage): Connection | null {
  const token = req.headers.authorization?.replace(/^Bearer /, '') ?? '';
  return [...connections].find((c) => (c.access.get(token) ?? 0) > Date.now()) ?? null;
}

/** The person removes the extension in the settings of the website. */
export function end(req: IncomingMessage): void {
  const connection = personOf(req);
  if (connection) connections.delete(connection);
}

const ENDED: Answer = [401, { error: 'This connection has ended.', code: 'EXTENSION_SESSION_ENDED' }];

export function profile(req: IncomingMessage, action: string | null, body: Record<string, unknown>): Answer {
  switch (action) {
    case 'extension-code': {
      // Only the website may ask for one, for the person who is signed in there
      if (req.headers['x-website'] !== 'signed-in' || !/^[\w-]{43}$/.test(text(body.challenge))) return [401, { error: 'Unauthorized' }];
      const code = secret();
      codes.set(code, { challenge: text(body.challenge), until: Date.now() + 120_000 });
      return [200, { code, expiresInSeconds: 120 }];
    }
    case 'extension-exchange': {
      const known = codes.get(text(body.code));
      codes.delete(text(body.code));
      const fits = known && known.until > Date.now() && createHash('sha256').update(text(body.verifier)).digest('base64url') === known.challenge;
      if (!fits || !/^(chrome|edge|firefox|safari)$/.test(text(body.browser))) return [400, { error: 'This code does not work.', code: 'EXTENSION_CODE_INVALID' }];
      const connection: Connection = { refresh: secret(), before: null, access: new Map(), prompts: saved(33, Date.now()) };
      connections.add(connection);
      return session(connection);
    }
    case 'extension-refresh': {
      const token = text(body.refreshToken);
      const connection = [...connections].find((c) => c.refresh === token || c.before?.token === token);
      if (!connection) return ENDED;
      if (connection.refresh === token) {
        connection.before = { token, until: Date.now() + 30_000 };
        connection.refresh = secret();
      } else if ((connection.before?.until ?? 0) < Date.now()) {
        connections.delete(connection);
        return ENDED;
      }
      return session(connection);
    }
    case 'extension-disconnect': {
      const token = text(body.refreshToken);
      for (const c of connections) if (c.refresh === token || c.before?.token === token) connections.delete(c);
      return [200, { ok: true }];
    }
    default:
      return [404, { error: 'Not found' }];
  }
}

export function prompts(req: IncomingMessage, query: URLSearchParams): Answer {
  const connection = personOf(req);
  if (!connection) return [401, { error: 'Unauthorized' }];
  const id = query.get('id');
  const one = connection.prompts.find((p) => p.id === id);
  if (id && !one) return [404, { error: 'Prompt not found', code: 'PROMPT_NOT_FOUND' }];
  if (req.method === 'DELETE') {
    connection.prompts = connection.prompts.filter((p) => p !== one);
    return [200, { success: true }];
  }
  if (one) return [200, { ...one, tags: [], createdAt: one.updatedAt }];
  const from = Number(query.get('cursor') ?? 0);
  const to = from + Number(query.get('limit') ?? 50);
  const items = connection.prompts.slice(from, to).map(({ fullContent, ...rest }) => ({ ...rest, snippet: fullContent.slice(0, 160), contentLength: fullContent.length, tags: [], createdAt: rest.updatedAt }));
  return [200, { items, nextCursor: to < connection.prompts.length ? String(to) : null }];
}

/** The website's page. Nobody is connected without pressing the button. */
export const CONNECT_PAGE = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Connect the extension</title>
<main><h1>Connect the Bedrock extension to this account?</h1><p>${PERSON.email}</p>
<button id="yes">Connect</button> <button id="no">Cancel</button><p id="status" role="status"></p></main>
<script>
  const given = new URLSearchParams(location.search);
  const [state, challenge] = [given.get('state'), given.get('challenge')];
  const show = (text) => { document.getElementById('status').textContent = text; };
  const post = (message) => window.postMessage({ version: 1, state, ...message }, window.location.origin);
  if (![state, challenge].every((value) => /^[\\w-]{43}$/.test(value ?? ''))) show('This link is not complete.');
  else {
    let late;
    window.addEventListener('message', (event) => {
      if (event.source !== window || event.origin !== window.location.origin || event.data?.type !== 'bedrock-extension/connected') return;
      clearTimeout(late);
      show(event.data.ok ? 'Connected. You can close this tab.' : 'That did not work. Open the extension and try again.');
    });
    document.getElementById('yes').addEventListener('click', async () => {
      const answer = await fetch('/api/user/profile?action=extension-code', { method: 'POST', headers: { 'X-Website': 'signed-in' }, body: JSON.stringify({ challenge }) });
      const { code } = await answer.json();
      late = setTimeout(() => show('The Bedrock extension did not answer. Open it and try again.'), 5000);
      post({ type: 'bedrock-extension/connect', code });
    });
    document.getElementById('no').addEventListener('click', () => {
      post({ type: 'bedrock-extension/cancelled' });
      show('Not connected.');
    });
  }
</script></html>`;
