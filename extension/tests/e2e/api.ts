import { readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { personOf, profile, prompts } from './account.ts';

/**
 * A stand-in for the Bedrock server, with the real addresses, field names and error codes (docs/DISCOVERY.md). It has no
 * settings: a word in square brackets in the idea or in the change says what should happen. So both browsers can use it
 * at the same time.
 */
export const PLANTS = 'an app that tells me which plant needs water today';

const QUESTIONS = [
  { id: 'q1', questionText: 'Where do you want to use this plant app?', questionType: 'single_select', options: ['On my phone', 'In the browser', 'As a small chat bot', 'Not sure, choose for me'] },
  { id: 'q2', questionText: 'What should it remind you about?', questionType: 'multi_select', options: ['Watering', 'Sunlight', 'Fertiliser', 'Repotting', 'Not sure, choose for me'] },
  { id: 'q3', questionText: 'How should it know when a plant needs water?', questionType: 'single_select', options: ['I set the days for each plant', 'It knows common plants and their needs', 'It looks at the weather and the season', 'Not sure, choose for me'] },
  { id: 'q4', questionText: 'Is there anything it must never do?', questionType: 'free_text' },
];
/** What it asks. The pictures for the stores put the questions here that the real server once asked (store.ts). */
export const ask: { questions: readonly object[] } = { questions: QUESTIONS };
/** A real answer of the server, recorded once. */
const RECORDED = readFileSync('tests/fixtures/api/prompt.sse', 'utf8');
export const WRITTEN = (JSON.parse(RECORDED.split('\n').findLast((line) => line.includes('"done"'))?.slice(6) ?? '{}') as { promptText: string }).promptText.trim();
const EVENTS = RECORDED.split('\n\n').filter(Boolean).map((event) => `${event}\n\n`);

/** What an attacker could make an AI write. Each part would leave a mark if it ran. */
export const HOSTILE = [
  '# Title <img src=x onerror="window.ran=1">',
  '<script>window.ran=2</script>',
  '[press me](javascript:window.ran=3)',
  '<svg onload="window.ran=4"><script>window.ran=5</script></svg>',
  '<iframe srcdoc="<script>parent.ran=6</script>"></iframe>',
  '![picture](https://example.org/picture.png)',
  '```html\n<script>window.ran=7</script>\n```',
  'The end.',
].join('\n\n');

export interface Seen {
  method: string;
  path: string;
  /** What follows the path, for example `?action=…`. */
  query: string;
  headers: IncomingMessage['headers'];
  body: Record<string, unknown>;
  /** The browser hung up before the answer was complete. */
  aborted: boolean;
}
/** Everything the extension has sent. */
export const seen: Seen[] = [];
const counts = new Map<string, number>();

const json = (res: ServerResponse, status: number, body: object, headers: Record<string, string> = {}) => res.writeHead(status, { 'Content-Type': 'application/json', ...headers }).end(JSON.stringify(body));
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function bodyOf(req: IncomingMessage): Promise<Record<string, unknown>> {
  let text = '';
  for await (const chunk of req) text += String(chunk);
  return text ? (JSON.parse(text) as Record<string, unknown>) : {};
}

/** The same mistake for every request, where the words ask for one. True: the answer is out. */
function refuse(req: IncomingMessage, res: ServerResponse, words: string, nth: number): boolean {
  if (words.includes('[token refused once]') && nth === 1) json(res, 401, { error: 'Unauthorized' });
  else if (words.includes('[busy once]') && nth === 1) json(res, 429, { error: 'Too many requests', code: 'RATE_LIMIT_EXCEEDED', retryAfterSeconds: 2 }, { 'Retry-After': '2' });
  else if (words.includes('[quota]')) json(res, 429, { error: 'Free tier quota exceeded', code: 'FREE_TIER_QUOTA_EXCEEDED', limit: 10, used: 10, resetMs: 18_000_000 });
  else if (words.includes('[down]')) json(res, 503, { error: 'AI service busy', code: 'AI_ALL_PROVIDERS_FAILED' }, { 'Retry-After': '15' });
  else if (words.includes('[account]') && !personOf(req)) json(res, 401, { error: 'Unauthorized' });
  else return false;
  return true;
}

async function write(res: ServerResponse, words: string) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
  if (words.includes('[endless]')) {
    for (let i = 1; !res.destroyed && i < 2000; i++) {
      res.write(`data: ${JSON.stringify({ token: i % 12 ? `word${i} ` : `\n\nParagraph ${i / 12}. ` })}\n\n`);
      await pause(20);
    }
    return;
  }
  if (words.includes('[hostile]')) {
    for (const token of HOSTILE.match(/[^]{1,7}/g) ?? []) res.write(`data: ${JSON.stringify({ token })}\n\n`);
    res.end(`data: ${JSON.stringify({ done: true, promptText: HOSTILE })}\n\n`);
    return;
  }
  const end = words.includes('[cut]') || words.includes('[broken]') ? 400 : EVENTS.length;
  for (let i = 0; i < end && !res.destroyed; i += 60) {
    res.write(EVENTS.slice(i, Math.min(end, i + 60)).join(''));
    await pause(5);
  }
  if (words.includes('[broken]')) res.write(`data: ${JSON.stringify({ error: 'The provider stopped', code: 'AI_STREAM_FAILED' })}\n\n`);
  res.end();
}

/** False: this address belongs to something else. */
export async function answer(req: IncomingMessage, res: ServerResponse, { pathname: path, search: query, searchParams }: URL): Promise<boolean> {
  if (!path.startsWith('/api/')) return false;
  const entry: Seen = { method: req.method ?? '', path, query, headers: req.headers, body: await bodyOf(req), aborted: false };
  seen.push(entry);
  res.on('close', () => (entry.aborted = !res.writableFinished));
  const { body } = entry;
  const idea = typeof body.idea === 'object' && body.idea ? String(Reflect.get(body.idea, 'rawText')) : String(body.ideaText ?? '');
  // What should happen is said for the questions, or with "write:" in front for the writing
  const words = path === '/api/ai/refine' ? String(body.instruction) : path === '/api/ai/synthesize' ? idea.replaceAll('[write:', '[') : idea.replace(/\[write:[^\]]*\]/g, '');
  const key = path + words;
  const nth = (counts.get(key) ?? 0) + 1;
  counts.set(key, nth);

  if (path === '/api/prompts') json(res, ...prompts(req, searchParams));
  else if (req.method !== 'POST') res.writeHead(405).end();
  else if (path === '/api/user/profile') json(res, ...profile(req, searchParams.get('action'), body));
  else if (path === '/api/ai/generate-questions') {
    if (words.includes('[slow]')) await pause(1500);
    if (words.includes('[vague]') && !body.force) json(res, 200, { status: 'needs_detail', reason: 'not_a_request', examples: ['An app that reminds me to water my plants', 'A poster for our summer party'], canOverride: true });
    else if (!refuse(req, res, words, nth)) json(res, 200, { status: 'questions', clarity: 'vague', questions: words.includes('[clear]') ? [] : ask.questions });
  } else if (path === '/api/ai/synthesize') {
    if (words.includes('[quiet]')) await pause(800);
    if (!refuse(req, res, words, nth)) await write(res, words);
  } else if (path === '/api/ai/refine') {
    if (words.includes('[slow]')) await pause(1500);
    if (!refuse(req, res, words, nth)) json(res, 200, { updatedMarkdown: `${String(body.currentPrompt)}\n\n## Changed\n\n${words}`, summary: `The prompt now follows your wish: ${words}` });
  } else res.writeHead(404).end();
  return true;
}
