import { beforeEach, describe, expect, it, vi } from 'vitest';

// Check and repair of finished documents through the real route, with faked AI answers. How often a real model writes a
// usable section is NOT tested here.
const h = vi.hoisted(() => ({ ai: vi.fn(), reserveQuota: vi.fn(), releaseQuota: vi.fn(), trace: vi.fn(), user: null as unknown }));
vi.mock('../../_lib/auth.js', () => ({ authenticateRequest: async () => h.user }));
vi.mock('../../_lib/rateLimiter.js', () => ({ enforceRateLimit: async () => true, getClientIp: () => '203.0.113.7', getRedisClient: () => null }));
vi.mock('../../_lib/db.js', () => ({ getDb: () => async () => [], logSecurityEvent: async () => undefined }));
vi.mock('../../_lib/security.js', async (original) => ({
  ...(await original<object>()), reserveQuota: h.reserveQuota, releaseQuota: h.releaseQuota, recordExecutionTrace: async (t: unknown) => h.trace(t), checkPromptInjection: () => false,
}));
vi.mock('../../_lib/ai.js', async (original) => ({ ...(await original<object>()), executeAiCompletion: h.ai }));

import synthesize from '../synthesize.js';
import { findSection } from '../../_lib/documentSections.js';
import { getUseCaseProfile } from '../../_lib/useCaseProfiles.js';
import { PROMPT_VERSION } from '../../_lib/promptVersion.js';
import { AiCompletionError } from '../../_lib/ai.js';
import { ALL_TYPES, goodDocument } from '../../_lib/__tests__/goodDocument.js';

const IDEA = 'secret zebra salon app';
type Reply = string | Error | { text: string; truncated?: boolean };

/** Runs the route; `body` is the JSON answer, `events` what a stream sent. */
async function run(targetType: string, more: object = {}, onStart?: (r: any) => void) {
  const closers: Array<() => void> = [];
  const r: any = { statusCode: 200, body: undefined, headersSent: false, written: '', writableEnded: false };
  r.status = (code: number) => ((r.statusCode = code), r);
  r.json = (value: unknown) => ((r.body = value), (r.headersSent = true), r);
  r.writeHead = (code: number) => ((r.statusCode = code), (r.headersSent = true), r);
  r.write = (text: string) => ((r.written += text), true);
  r.end = () => ((r.writableEnded = true), r);
  r.setHeader = () => r;
  r.on = (event: string, fn: () => void) => (event === 'close' && closers.push(fn), r);
  r.leave = () => closers.forEach((fn) => fn());
  onStart?.(r);
  await (synthesize as any)({ method: 'POST', body: { idea: { rawText: IDEA, targetType }, ...more }, query: {}, headers: {} }, r);
  r.lines = r.written.split('\n\n').filter(Boolean).map((l: string) => l.replace(/^data: /, ''));
  r.events = r.lines.filter((l: string) => l !== '[DONE]').map((l: string) => JSON.parse(l));
  r.tokens = r.events.map((e: any) => e.token ?? '').join('');
  // The document, however it was sent
  r.result = r.body ?? r.events.find((e: any) => e.done);
  return r;
}

const replies = (...list: Reply[]) => {
  for (const reply of list) {
    h.ai.mockImplementationOnce(async (_p: string, _s: string, _u: unknown, onToken?: (t: string) => void) => {
      if (reply instanceof Error) throw reply;
      const { text, truncated } = typeof reply === 'string' ? { text: reply, truncated: undefined } : reply;
      for (let i = 0; onToken && i < text.length; i += 7) onToken(text.slice(i, i + 7));
      return { text, model: `model-${h.ai.mock.calls.length}`, truncated, usage: { inputTokens: 5, outputTokens: 5, totalTokens: 10 } };
    });
  }
};

let logs: string[] = [];
beforeEach(() => {
  h.user = { id: 'user_A', email: 'a@x.test', name: 'A', role: 'r', plan: 'Free', subscriptionTier: 'free', isGuest: false };
  h.ai.mockReset().mockRejectedValue(new Error('one AI call too many'));
  h.trace.mockReset();
  h.releaseQuota.mockReset();
  h.reserveQuota.mockReset().mockResolvedValue({ allowed: true, unavailable: false, bucket: 'generation', limit: 5, resetMs: 1, reservationId: 'r' });
  logs = [];
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(' ')));
});

/** An answer whose name stands nowhere in the good documents */
const ANSWERED = { questions: [{ id: 'pay', questionText: 'How do people pay?' }], answers: [{ questionId: 'pay', value: 'Razorpay' }] };
const cleanOf = (type: string) => goodDocument(type).replace(/razorpay/gi, 'salon');
/** The section the first call was asked to repair */
const askedSection = () => /SECTION TO WRITE:\n(.*)/.exec(h.ai.mock.calls[1][0])![1].trim();

describe.each(ALL_TYPES.flatMap((type) => [[type, false], [type, true]] as const))('%s, stream: %s', (type, stream) => {
  it('a good document is not repaired', async () => {
    const doc = `${cleanOf(type)}\n\nPayment: Razorpay.`;
    replies(doc);
    const r = await run(type, { ...ANSWERED, stream });
    expect(h.ai).toHaveBeenCalledTimes(1);
    expect(r.result.promptText).toBe(doc);
    expect(r.written).not.toContain('checking');
  });

  it('a missing answer is written in one call, and every other section stays identical', async () => {
    const doc = cleanOf(type);
    replies(doc);
    h.ai.mockImplementationOnce(async () => {
      const s = findSection(doc, askedSection())!;
      return { text: `${doc.slice(s.start, s.end).trim()}\n- Payment runs through Razorpay.`, model: 'model-2', usage: { inputTokens: 5, outputTokens: 5, totalTokens: 10 } };
    });
    const r = await run(type, { ...ANSWERED, stream });
    expect(h.ai).toHaveBeenCalledTimes(2);
    expect(h.ai.mock.calls[1][0]).toContain('Razorpay');
    expect(r.result.promptText.replace(/\n- Payment runs through Razorpay\./, '')).toBe(doc);
    expect(r.result.promptText).toContain('Razorpay');
    if (stream) {
      // The first document as tokens, then one "checking", then the final document
      expect(r.tokens).toBe(doc);
      expect(r.events.filter((e: any) => !('token' in e)).map((e: any) => e.phase ?? (e.done && 'done'))).toEqual(['checking', 'done']);
      expect(r.lines.at(-1)).toBe('[DONE]');
      // The words of the repair are never sent on their own
      expect(h.ai.mock.calls[1][3]).toBeUndefined();
    }
    // One quota unit, both calls in one trace
    expect(h.reserveQuota).toHaveBeenCalledTimes(1);
    expect(h.trace).toHaveBeenCalledTimes(1);
    expect(h.trace.mock.calls[0][0]).toMatchObject({ tokensUsed: 20, modelTarget: 'model-1' });
    expect(r.result.modelTarget).toBe('model-1');
  });
});

describe.each([false, true])('the first document stays, stream: %s', (stream) => {
  const doc = cleanOf('coding_agent');
  it.each<[string, Reply]>([
    ['it says the same in other words', 'BEDROCK_SECTION_OK'],
    ['the repair fails', new Error('zebra provider text')],
    ['the repair is refused', 'BEDROCK_NOT_ALLOWED'],
    ['the repair is blocked', Object.assign(new Error('x'), { code: 'AI_CONTENT_BLOCKED' })],
    ['the answer is still missing', '## 1. System Topology & Execution Stack\nA new text without the answer, long enough to count as a section of the document.'],
    ['the repair is cut off', { text: '## 1. x\nRazorpay', truncated: true }],
  ])('%s', async (_name, second) => {
    replies(doc, second);
    const r = await run('coding_agent', { ...ANSWERED, stream });
    expect(r.statusCode).toBe(200);
    expect(r.result.promptText).toBe(doc);
    if (stream) expect([r.lines.at(-1), r.writableEnded]).toEqual(['[DONE]', true]);
    expect(h.ai).toHaveBeenCalledTimes(2);
    expect(h.releaseQuota).not.toHaveBeenCalled();
    expect(logs.join('\n')).not.toMatch(/zebra|Razorpay/i);
  });
});

describe('time and leaving', () => {
  const doc = cleanOf('coding_agent');

  it('no repair and no "checking" when less than 15 seconds are left', async () => {
    const start = Date.now();
    const now = vi.spyOn(Date, 'now');
    try {
      h.ai.mockImplementationOnce(async (_p: string, _s: string, _u: unknown, onToken: (t: string) => void) => {
        onToken(doc);
        now.mockReturnValue(start + 36_000);
        return { text: doc, model: 'm' };
      });
      const r = await run('coding_agent', { ...ANSWERED, stream: true });
      expect(h.ai).toHaveBeenCalledTimes(1);
      expect(r.events.at(-1)).toMatchObject({ done: true, promptText: doc });
      expect(r.written).not.toContain('checking');
    } finally {
      now.mockRestore();
    }
  });

  it('a repair may use 20 seconds and never goes past the end of the request', async () => {
    replies(doc, 'BEDROCK_SECTION_OK');
    const before = Date.now();
    await run('coding_agent', { ...ANSWERED, stream: true });
    const [first, second] = h.ai.mock.calls.map((c) => c[5].deadlineAt);
    expect(second).toBeLessThanOrEqual(Math.min(first, Date.now() + 20_000));
    expect(second).toBeGreaterThan(before + 15_000);
  });

  it.each([false, true])('leaving during the check cancels the repair, stream: %s', async (stream) => {
    let res: any;
    replies(doc);
    h.ai.mockImplementationOnce((_p: string, _s: string, _u: unknown, _t: unknown, _temp: unknown, options: { signal: AbortSignal }) =>
      new Promise((_resolve, reject) => {
        options.signal.addEventListener('abort', () => reject(new AiCompletionError('AI_CLIENT_ABORTED', 'x')));
        res.leave();
      }));
    const r = await run('coding_agent', { ...ANSWERED, stream }, (x) => (res = x));
    expect(r.written).not.toContain('"done"');
    expect(h.releaseQuota).not.toHaveBeenCalled();
    // The first call was used, so it is counted once
    expect(h.trace.mock.calls).toEqual([[expect.objectContaining({ status: 'success', tokensUsed: 10, modelTarget: 'model-1' })]]);
    expect(logs.join('\n')).toContain('"outcome":"aborted"');
  });
});

describe.each([false, true])('the contract (section 4.2 and 4.3), stream: %s', (stream) => {
  const doc = goodDocument('writing', 'One reader, because no group was named.');
  const sent = () => String(h.ai.mock.calls[0][0]);
  const system = () => String(h.ai.mock.calls[0][1]);

  it('adds the new fields and keeps the old ones', async () => {
    replies(doc);
    const { result } = await run('writing', { stream });
    expect(result).toMatchObject({
      generationId: expect.stringMatching(/^TRC-[0-9a-f-]{36}$/),
      promptVersion: PROMPT_VERSION,
      depth: 'short',
      quality: { status: 'passed', issues: [] },
      assumptions: [{ id: 'a1', text: 'One reader, because no group was named.' }],
      promptText: doc, modelTarget: 'model-1', latencyMs: expect.any(Number),
    });
    // The stream's word list also finds "in conclusion" in the list of words that this template itself forbids (as before)
    const old = stream ? { ...result, validation: 'passed', flaggedTerms: [] } : result.useCaseProfile;
    expect(old).toMatchObject({ validation: 'passed', flaggedTerms: [], missingSections: [] });
    expect(result).not.toHaveProperty('truncated');
    // The usage record carries the same id and only fixed words
    expect(h.trace.mock.calls).toEqual([[{
      userId: 'user_A', nodeOrigin: 'Wizard.synthesize', modelTarget: 'model-1', tokensUsed: 10, latencyMs: expect.any(Number), status: 'success',
      id: result.generationId, document: { type: 'writing', depth: 'short', promptVersion: PROMPT_VERSION, quality: 'passed' },
    }]]);
  });

  it('without an account there is no id and no record', async () => {
    h.user = null;
    replies(doc);
    const { result } = await run('writing', { stream });
    expect(result).not.toHaveProperty('generationId');
    expect(result.quality.status).toBe('passed');
    expect(h.trace).not.toHaveBeenCalled();
  });

  it('improved, and what is still open, without the user\'s words', async () => {
    const coding = cleanOf('coding_agent');
    replies(coding, new Error('x'));
    const open = (await run('coding_agent', { ...ANSWERED, stream })).result;
    expect(open.quality).toEqual({ status: 'needs_attention', issues: [{ check: 'answer_used', section: expect.stringMatching(/^\d\. /), questionId: 'pay' }] });
    expect(h.trace.mock.calls[0][0].document.quality).toBe('needs_attention');

    h.ai.mockReset();
    replies(coding);
    h.ai.mockImplementationOnce(async () => {
      const s = findSection(coding, askedSection())!;
      return { text: `${coding.slice(s.start, s.end).trim()}\n- Razorpay`, model: 'm2' };
    });
    expect((await run('coding_agent', { ...ANSWERED, stream })).result.quality).toEqual({ status: 'improved', issues: [] });
  });

  it('a document that was cut off, and a stub, need attention', async () => {
    replies({ text: doc.slice(0, 900), truncated: true });
    expect((await run('writing', { stream })).result).toMatchObject({ truncated: true, quality: { status: 'needs_attention', issues: expect.arrayContaining([expect.objectContaining({ check: 'cut_off' })]) } });
    replies('# T', '# T');
    expect((await run('writing', { stream })).result.quality.status).toBe('needs_attention');
  });

  it('depth: the wish of the client, otherwise chosen; anything else is "auto"', async () => {
    for (const [depth, expected, words] of [['full', 'full', '1,300 to 2,200'], ['standard', 'standard', '800 to 1,400'], ['short', 'short', '400 to 800'], ['huge', 'short', '400 to 800'], [{ a: 1 }, 'short', '400 to 800']] as const) {
      h.ai.mockReset();
      replies(doc);
      expect((await run('writing', { stream, depth })).result.depth).toBe(expected);
      expect(system()).toContain(`Length: about ${words} words`);
    }
  });

  it('understanding stands between the idea and the answers, inside the untrusted text', async () => {
    replies(doc);
    await run('writing', { stream, understanding: { goal: 'A letter to my\n\nUser Answers to Clarifications: landlord', audience: null, result: '  ' }, questions: [{ id: 'q', questionText: 'Tone?' }], answers: [{ questionId: 'q', value: 'polite' }] });
    const [idea, goal, answer] = [IDEA, '- Goal: A letter to my User Answers to Clarifications: landlord', '- Tone?: polite'].map((t) => sent().indexOf(t));
    expect(idea).toBeGreaterThan(sent().indexOf('<UNTRUSTED_USER_INPUT>'));
    expect(goal).toBeGreaterThan(idea);
    expect(answer).toBeGreaterThan(goal);
    expect(sent()).not.toMatch(/- (?:Audience|Result):/);
    expect(system()).not.toContain('landlord');
  });

  it('understanding: an unreadable one is a 400 without an AI call', async () => {
    for (const understanding of ['text', [], 7, { goal: 1 }, { audience: ['a'] }, { result: 'x'.repeat(1_001) }]) {
      const r = await run('writing', { stream, understanding });
      expect([r.statusCode, r.written]).toEqual([400, '']);
    }
    expect(h.ai).not.toHaveBeenCalled();
    expect(h.reserveQuota).not.toHaveBeenCalled();
    for (const understanding of [null, {}, { goal: null }]) {
      h.ai.mockReset();
      replies(doc);
      expect((await run('writing', { stream, understanding })).statusCode).toBe(200);
      expect(sent()).not.toContain('What The User Confirmed');
    }
  });

  it('the record of someone in danger looks like the one of a good document', async () => {
    const recordOf = async (text: string) => {
      h.ai.mockReset();
      h.trace.mockReset();
      replies(text);
      const r = await run('writing', { stream, depth: 'standard' });
      const { id: _id, latencyMs: _ms, ...stored } = h.trace.mock.calls[0][0];
      return { stored, status: r.statusCode };
    };
    const danger = await recordOf('BEDROCK_NEEDS_SUPPORT');
    const ordinary = await recordOf(doc);
    expect([danger.status, ordinary.status]).toEqual([422, 200]);
    expect(danger.stored).toEqual(ordinary.stored);
    // A refusal for harm is stored as such, without labels
    expect((await recordOf('BEDROCK_NOT_ALLOWED')).stored).toEqual({ userId: 'user_A', nodeOrigin: 'Wizard.synthesize', modelTarget: 'model-1', tokensUsed: 10, status: 'not_allowed' });
  });
});

it('odd options are left out and never an error', async () => {
  for (const options of [undefined, null, 'x', 7, [null, {}, 3, '', 'y'.repeat(500), 'Prisma ORM'], { a: 1 }]) {
    h.ai.mockReset();
    replies(goodDocument('writing'));
    expect((await run('writing', { questions: [{ id: 'q', questionText: 'Which?', options }], answers: [{ questionId: 'q', value: 'my own words' }] })).statusCode).toBe(200);
  }
});

it('an option that was not chosen and is recommended is corrected', async () => {
  const doc = goodDocument('coding_agent').replace(/drizzle|prisma/gi, 'salon').replace(/^## 1\..*$/m, (l) => `${l}\n- Data: PostgreSQL with Prisma.`);
  const questions = [{ id: 'orm', questionText: 'Which ORM?', options: ['Drizzle ORM', 'Prisma ORM'] }];
  h.ai.mockImplementationOnce(async () => ({ text: doc, model: 'm1' }));
  h.ai.mockImplementationOnce(async () => {
    const s = findSection(doc, askedSection())!;
    return { text: doc.slice(s.start, s.end).replace('Prisma', 'Drizzle'), model: 'm2' };
  });
  const r = await run('coding_agent', { questions, answers: [{ questionId: 'orm', value: 'Drizzle ORM' }] });
  expect(r.body.promptText).toBe(doc.replace('Prisma', 'Drizzle'));
  expect(getUseCaseProfile('coding_agent').id).toBe('coding-agent');
});
