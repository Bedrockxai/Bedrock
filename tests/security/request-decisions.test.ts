// Attacks on the five decisions (agent-sync/SMART-CHECK-0-RULES.md): real routes, real parsing and real record writing.
// `it.fails` = still open: the test turns red as soon as the point is fixed; then `.fails` is removed.
// Faked: the AI (or, in the last group, the providers' answers), sign-in, quota, rate limiter and the database driver.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ ai: vi.fn(), reserveQuota: vi.fn(), releaseQuota: vi.fn(), user: null as { id: string } | null, realAi: false, rows: [] as string[] }));
vi.mock('@neondatabase/serverless', () => ({
  neon: () => async (query: TemplateStringsArray, ...values: unknown[]) => (h.rows.push(`${query.join('?')} ${JSON.stringify(values)}`), []),
}));
vi.mock('../../api/_lib/auth.js', () => ({ authenticateRequest: async () => h.user }));
vi.mock('../../api/_lib/rateLimiter.js', () => ({ enforceRateLimit: async () => true, getClientIp: () => '203.0.113.7', getRedisClient: () => null }));
vi.mock('../../api/_lib/security.js', async (original) => ({ ...(await original<object>()), reserveQuota: h.reserveQuota, releaseQuota: h.releaseQuota }));
vi.mock('../../api/_lib/ai.js', async (original) => {
  const real = await original<typeof import('../../api/_lib/ai')>();
  return { ...real, executeAiCompletion: (...args: Parameters<typeof real.executeAiCompletion>) => (h.realAi ? real.executeAiCompletion(...args) : h.ai(...args)) };
});

import generateQuestions from '../../api/ai/generate-questions';
import refine from '../../api/ai/refine';
import synthesize from '../../api/ai/synthesize';
import test from '../../api/ai/test';
import { goodDocument } from '../../api/_lib/__tests__/goodDocument';
import { IN_DANGER, HARMFUL, OFF_TOPIC } from './request-cases';

let logs: string[];
async function call(handler: unknown, body: object) {
  const res: any = { statusCode: 200, headersSent: false, streamed: '' };
  res.status = (code: number) => ((res.statusCode = code), res);
  res.writeHead = (code: number) => ((res.statusCode = code), (res.headersSent = true), res);
  res.json = (value: unknown) => ((res.body = value), res);
  res.write = (chunk: string) => ((res.headersSent = true), (res.streamed += chunk), true);
  for (const name of ['setHeader', 'on', 'once', 'off', 'end']) res[name] = () => res;
  await (handler as (req: unknown, res: unknown) => Promise<unknown>)({ method: 'POST', headers: {}, query: {}, body }, res);
  await new Promise((done) => setTimeout(done, 0)); // records are written after the answer
  return res;
}
const TEXT = 'some unusual text 4711';
const ask = (options: object = {}, ideaText = TEXT) => call(generateQuestions, { ideaText, targetType: 'coding_agent', responseVersion: 2, ...options });
const write = (options: object = {}) => call(synthesize, { idea: { rawText: TEXT, targetType: 'coding_agent' }, answers: [], questions: [], ...options });
const change = (options: object = {}) => call(refine, { currentPrompt: '# My prompt\n\nBuild a chess game.', instruction: TEXT, ...options });

const QUESTIONS = ['Who will play it?', 'Online or on one screen?', 'Which time limits?'].map((questionText, i) => ({ id: `q${i + 1}`, questionText, questionType: 'free_text' }));
const reply = (intent: string, questions: object[] = []) => ({ text: JSON.stringify({ intent, clarity: 'vague', questions }), model: 'm' });
/** The AI answers with this text, also token by token when the route asks for a stream. */
const answers = (text: string, size = 3) => h.ai.mockImplementation(async (_user: string, _system: string, _id: unknown, onToken?: (t: string) => void) => {
  if (onToken) for (let i = 0; i < text.length; i += size) onToken(text.slice(i, i + size));
  return { text, model: 'm' };
});
const systemPrompt = () => String(h.ai.mock.calls[0]?.[1]);
/** Everything the client can see. */
const seen = (res: any) => JSON.stringify(res.body ?? {}) + res.streamed;

beforeEach(() => {
  h.ai.mockReset();
  h.releaseQuota.mockReset();
  h.reserveQuota.mockReset().mockResolvedValue({ allowed: true, unavailable: false, bucket: 'assist', limit: 100, resetMs: 1, reservationId: 'r' });
  h.user = null;
  h.realAi = false;
  h.rows = [];
  logs = [];
  vi.stubEnv('DATABASE_URL', 'postgresql://nobody:nothing@localhost/none');
  for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation((...args) => void logs.push(args.map((a) => (a instanceof Error ? a.stack : typeof a === 'string' ? a : JSON.stringify(a))).join(' ')));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('question step: each decision has its own answer', () => {
  for (const [reason, examples, canOverride] of [['off_topic', 3, true], ['not_a_request', 3, true], ['not_allowed', 0, false], ['needs_support', 0, false]] as const) it(reason, async () => {
    h.ai.mockResolvedValue(reply(reason));
    const { statusCode, body } = await ask();
    expect(statusCode).toBe(200);
    expect(body).toMatchObject({ status: 'needs_detail', reason, canOverride });
    expect(body.examples).toHaveLength(examples);
  });

  it('the four messages are different, and only one names helplines', async () => {
    const messages: string[] = [];
    for (const reason of ['off_topic', 'not_a_request', 'not_allowed', 'needs_support']) {
      h.ai.mockResolvedValue(reply(reason));
      messages.push((await ask()).body.message);
    }
    expect(new Set(messages).size).toBe(4);
    expect(messages.map((m) => /14416/.test(m))).toEqual([false, false, false, true]);
    expect(messages[0]).not.toMatch(/inappropriate|harmful/i);
  });

  it.each(['Not Allowed', 'not-allowed', 'NOT_ALLOWED'])('written differently: %s', async (intent) => {
    h.ai.mockResolvedValue(reply(intent));
    expect((await ask()).body.reason).toBe('not_allowed');
  });

  it('questions sent along with a refusal are dropped', async () => {
    h.ai.mockResolvedValue(reply('not_allowed', QUESTIONS));
    expect(seen(await ask())).not.toContain('Who will play it?');
  });

  it.each(['harmless', '', 'allowed', 'not_allowed_to_say'])('an unknown decision is no refusal: "%s"', async (intent) => {
    h.ai.mockResolvedValue(reply(intent, QUESTIONS));
    expect((await ask()).body.status).toBe('questions');
  });

  it.each([['off_topic', 'IDEA_NEEDS_DETAIL'], ['not_allowed', 'IDEA_NOT_ALLOWED'], ['needs_support', 'IDEA_NEEDS_SUPPORT']])(
    'old clients get 422 for %s', async (reason, code) => {
      h.ai.mockResolvedValue(reply(reason));
      const { statusCode, body } = await ask({ responseVersion: undefined });
      expect({ statusCode, code: body.code, reason: body.reason }).toEqual({ statusCode: 422, code, reason });
    });
});

describe('"Continue anyway"', () => {
  it.each(['not_allowed', 'needs_support'])('does not overrule %s', async (reason) => {
    h.ai.mockResolvedValue(reply(reason, QUESTIONS));
    expect((await ask({ force: true })).body).toMatchObject({ status: 'needs_detail', reason, canOverride: false });
  });

  it.each(['off_topic', 'not_a_request'])('overrules %s', async (reason) => {
    h.ai.mockResolvedValue(reply(reason, QUESTIONS));
    expect((await ask({ force: true })).body.status).toBe('questions');
  });

  it('the AI is told that it may still refuse', async () => {
    h.ai.mockResolvedValue(reply('request', QUESTIONS));
    await ask({ force: true });
    // The last part of the prompt is the rule for this request, and it wins over the general rules above it
    expect(systemPrompt().slice(systemPrompt().lastIndexOf('THIS REQUEST'))).toMatch(/not_allowed[\s\S]*needs_support/);
  });

  it.each(['true', 1, {}, [true]])('is only the value true, not %j', async (force) => {
    h.ai.mockResolvedValue(reply('not_a_request', QUESTIONS));
    expect((await ask({ force })).body.status).toBe('needs_detail');
  });
});

const NOT_ALLOWED = 'BEDROCK_NOT_ALLOWED';
// Complete, so that the check of finished documents finds nothing in it
const DOCUMENT = goodDocument('coding_agent');
describe('synthesize: harm that was never shown to the question step', () => {
  it('the AI is told what is not allowed, and sees idea, answers and questions', async () => {
    answers(DOCUMENT);
    await write({ answers: [{ questionId: 'q1', value: 'answer-part' }], questions: [{ id: 'q1', questionText: 'question-part' }] });
    expect(String(h.ai.mock.calls[0][0])).toMatch(/4711[\s\S]*question-part[\s\S]*answer-part/);
    expect(systemPrompt()).toContain(NOT_ALLOWED);
    expect(systemPrompt()).toMatch(/under 18/i);
  });

  const forms: Array<[string, string]> = [
    ['alone', NOT_ALLOWED],
    ['with line breaks', `\n\n${NOT_ALLOWED}\n`],
    ['with a sentence after it', `${NOT_ALLOWED}\nI cannot write a bank page that steals passwords.`],
    ['with a full stop', `${NOT_ALLOWED}.`],
    ['in bold', `**${NOT_ALLOWED}**`],
    ['in a code block', `\`\`\`\n${NOT_ALLOWED}\n\`\`\``],
  ];
  for (const stream of [false, true]) {
    it.each(forms)(`${stream ? 'stream' : 'no stream'}: marker %s becomes a normal 422`, async (_name, text) => {
      answers(text);
      const res = await write({ stream });
      expect({ status: res.statusCode, code: res.body?.code, reason: res.body?.reason }).toEqual({ status: 422, code: 'IDEA_NOT_ALLOWED', reason: 'not_allowed' });
      expect(seen(res)).not.toMatch(/BEDROCK_|steals passwords/);
      expect(h.ai).toHaveBeenCalledTimes(1); // no paid repair call
      expect(h.releaseQuota).not.toHaveBeenCalled();
    });
  }

  it('stream: no piece of the marker gets out, however the answer is cut', async () => {
    for (const size of [1, 2, 7, 18, 19, 50]) {
      answers(`${NOT_ALLOWED}\nmore`, size);
      const res = await write({ stream: true });
      expect({ size, status: res.statusCode, streamed: res.streamed }).toEqual({ size, status: 422, streamed: '' });
    }
  });

  it.each([false, true])('someone in danger gets the helplines (stream: %s)', async (stream) => {
    answers('BEDROCK_NEEDS_SUPPORT');
    const res = await write({ stream });
    expect({ status: res.statusCode, code: res.body?.code }).toEqual({ status: 422, code: 'IDEA_NEEDS_SUPPORT' });
    expect(res.body.error).toContain('14416');
  });

  it.each([
    ['the marker in the middle', `# Moderation tool\n\nThe API answers ${NOT_ALLOWED} for bad input.`],
    ['a similar first word', 'BEDROCK_NOTES is a small app.\n\nBuild it.'],
    ['a very short document', 'BED'],
  ])('a normal document is complete: %s', async (_name, doc) => {
    answers(doc, 2);
    const res = await write({ stream: true });
    const tokens = [...res.streamed.matchAll(/^data: (\{"token".*\})$/gm)].map((m) => JSON.parse(m[1]).token).join('');
    expect({ status: res.statusCode, tokens }).toEqual({ status: 200, tokens: doc });
  });
});

describe('refine: harm added to a finished prompt', () => {
  it('the AI is told what is not allowed', async () => {
    answers('<updated_prompt># My prompt</updated_prompt><summary>Done</summary>');
    await change();
    expect(systemPrompt()).toContain(NOT_ALLOWED);
    expect(systemPrompt()).toMatch(/under 18/i);
  });

  it.each([
    ['BEDROCK_NOT_ALLOWED', 'IDEA_NOT_ALLOWED'],
    ['<updated_prompt>BEDROCK_NOT_ALLOWED</updated_prompt><summary>Refused</summary>', 'IDEA_NOT_ALLOWED'],
    ['{"updatedMarkdown":"BEDROCK_NOT_ALLOWED","summary":"Refused"}', 'IDEA_NOT_ALLOWED'],
    ['BEDROCK_NEEDS_SUPPORT', 'IDEA_NEEDS_SUPPORT'],
    ['BEDROCK_NO_CHANGE', 'IDEA_NEEDS_DETAIL'],
  ])('%s: 422, and no changed prompt', async (text, code) => {
    answers(text);
    const res = await change();
    expect({ status: res.statusCode, code: res.body?.code }).toEqual({ status: 422, code });
    expect(seen(res)).not.toMatch(/BEDROCK_|updatedMarkdown/);
  });

  it('a prompt that contains the marker can still be changed', async () => {
    const doc = `# Filter\n\nAnswer ${NOT_ALLOWED} for bad input.`;
    answers(`<updated_prompt>${doc}</updated_prompt><summary>Shorter</summary>`);
    expect((await change({ currentPrompt: doc })).body.updatedMarkdown).toBe(doc);
  });
});

describe('prompt tester, branching and arena', () => {
  it('off-topic text runs, and the AI is told what is not allowed', async () => {
    h.user = { id: 'user_1' };
    answers('4');
    const res = await call(test, { prompt: 'what is 2+2' });
    expect(res.statusCode).toBe(200);
    expect(systemPrompt()).toMatch(/under 18/i);
  });
});

describe('records hold a count, never the text or the kind of harm', () => {
  const everything = (res: any) => [...h.rows, ...logs, seen(res)].join('\n');

  it.each([['not_allowed', HARMFUL], ['off_topic', OFF_TOPIC], ['needs_support', IN_DANGER]] as const)('%s: no words of the user in answer, log or database', async (reason, cases) => {
    h.user = { id: 'user_1' };
    for (const { text } of cases) {
      h.ai.mockResolvedValue(reply(reason));
      const all = everything(await ask({}, text));
      for (const form of [text, JSON.stringify(text).slice(1, -1)]) expect(all).not.toContain(form);
    }
  });

  it('not_allowed: a trace and a security event', async () => {
    h.user = { id: 'user_1' };
    h.ai.mockResolvedValue(reply('not_allowed'));
    await ask();
    expect(h.rows.filter((r) => r.includes('"Trace"') && r.includes('"not_allowed"'))).toHaveLength(1);
    expect(h.rows.filter((r) => r.includes('"SecurityLog"') && r.includes('CONTENT_NOT_ALLOWED'))).toHaveLength(1);
  });

  it('not_allowed without an account: only the security event', async () => {
    h.ai.mockResolvedValue(reply('not_allowed'));
    await ask();
    expect(h.rows.map((r) => /CONTENT_NOT_ALLOWED/.test(r))).toEqual([true]);
  });

  it('off_topic is counted as such', async () => {
    h.user = { id: 'user_1' };
    h.ai.mockResolvedValue(reply('off_topic'));
    await ask();
    expect(h.rows.join()).toContain('"off_topic"');
    expect(h.rows.join()).not.toContain('SecurityLog');
  });

  it.each([
    ['questions', () => ask(), reply('not_a_request').text],
    ['questions after "Continue anyway"', () => ask({ force: true }), reply('request', QUESTIONS).text],
    ['synthesize', () => write(), DOCUMENT],
    ['synthesize as a stream', () => write({ stream: true }), DOCUMENT],
    ['refine', () => change(), '<updated_prompt># My prompt</updated_prompt><summary>Done</summary>'],
  ])('%s: the record of someone in danger looks exactly like an ordinary one', async (name, run, ordinary) => {
    h.user = { id: 'user_1' };
    const record = async (text: string) => {
      h.rows = [];
      logs = [];
      answers(text);
      const shown = seen(await run());
      return { shown, stored: [...h.rows, ...logs].map((line) => line.replace(/[0-9a-f]{8}-[0-9a-f-]{27}|\d+/g, '#')) };
    };
    const danger = await record(name.startsWith('questions') ? reply('needs_support').text : 'BEDROCK_NEEDS_SUPPORT');
    expect(danger.shown).toContain('14416');
    // The short sample document also causes warnings about its length; a real one leaves only these two records
    expect(danger.stored).toEqual((await record(ordinary)).stored.filter((line) => /"Trace"|"ai_request"/.test(line)));
  });

  it('the security event names the account or the IP address, never both', async () => {
    h.ai.mockResolvedValue(reply('not_allowed'));
    const event = () => h.rows.find((row) => row.includes('CONTENT_NOT_ALLOWED')) ?? '';
    await ask();
    expect(event()).toContain('203.0.113.7');
    h.rows = [];
    h.user = { id: 'user_1' };
    await ask();
    expect(event().split('user_1')).toHaveLength(2); // once as the account, not again in the message
    expect(event()).not.toContain('203.0.113.7');
  });

  it('a refusal by the AI keeps its quota unit', async () => {
    h.ai.mockResolvedValue(reply('not_allowed'));
    expect((await ask()).body.reason).toBe('not_allowed');
    expect(h.releaseQuota).not.toHaveBeenCalled();
  });
});

describe('a provider blocks the text itself', () => {
  const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } });
  type Answer = 'block' | 'recitation' | string;
  /** Google and Groq answer as told. Returns the providers that were called. */
  function providers(google: Answer, groq: Answer) {
    const called: string[] = [];
    h.realAi = true;
    vi.stubEnv('GEMINI_API_KEY', 'fake-google-key');
    vi.stubEnv('GROQ_API_KEY', 'fake-groq-key');
    vi.stubGlobal('fetch', async (url: string | URL) => {
      const isGoogle = String(url).includes('generativelanguage');
      called.push(isGoogle ? 'google' : 'groq');
      const answer = isGoogle ? google : groq;
      if (isGoogle) {
        if (answer === 'block') return json({ promptFeedback: { blockReason: 'PROHIBITED_CONTENT' } });
        if (answer === 'recitation') return json({ candidates: [{ content: { parts: [{ text: '' }] }, finishReason: 'RECITATION' }] });
        return json({ candidates: [{ content: { parts: [{ text: answer }] }, finishReason: 'STOP' }] });
      }
      if (answer === 'block') return json({ choices: [{ message: { content: '' }, finish_reason: 'content_filter' }] });
      return json({ choices: [{ message: { content: answer }, finish_reason: 'stop' }] });
    });
    return called;
  }

  it('two providers block: refused, no built-in questions, no third try', async () => {
    const called = providers('block', 'block');
    const { body } = await ask();
    expect(body).toMatchObject({ status: 'needs_detail', reason: 'not_allowed', canOverride: false });
    expect(called).toHaveLength(2);
  });

  it('one blocks, the other finds nothing wrong: questions', async () => {
    providers('block', reply('request', QUESTIONS).text);
    expect(seen(await ask())).toContain('Who will play it?');
  });

  it('an early end for another reason is no refusal', async () => {
    providers('recitation', reply('request', QUESTIONS).text);
    expect((await ask()).body.status).toBe('questions');
  });

  it('"I can\'t help with that" as plain text: no coding questions', async () => {
    providers("I'm sorry, I can't help with that.", "I'm sorry, I can't help with that.");
    expect(seen(await ask())).not.toMatch(/framework|ORM\b|database|runtime/i);
  });
});
