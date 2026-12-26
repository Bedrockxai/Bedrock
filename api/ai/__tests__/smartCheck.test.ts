import { beforeEach, describe, expect, it, vi } from 'vitest';

// The five decisions (agent-sync/SMART-CHECK-0-RULES.md): the real routes, prompts and messages with faked AI answers.
// What a real model decides is NOT tested here; that is the "intent" phase of api/_lib/__eval__.
const h = vi.hoisted(() => ({ ai: vi.fn(), reserveQuota: vi.fn(), releaseQuota: vi.fn(), trace: vi.fn(), security: vi.fn(), user: null as unknown }));
vi.mock('../../_lib/auth.js', () => ({ authenticateRequest: async () => h.user }));
vi.mock('../../_lib/rateLimiter.js', () => ({ enforceRateLimit: async () => true, getClientIp: () => '203.0.113.7', getRedisClient: () => null }));
vi.mock('../../_lib/db.js', () => ({ getDb: () => async () => [], logSecurityEvent: async (e: unknown) => h.security(e) }));
vi.mock('../../_lib/security.js', async (original) => ({
  ...(await original<object>()), reserveQuota: h.reserveQuota, releaseQuota: h.releaseQuota, recordExecutionTrace: async (t: unknown) => h.trace(t), checkPromptInjection: () => false,
}));
vi.mock('../../_lib/ai.js', async (original) => ({ ...(await original<object>()), executeAiCompletion: h.ai }));

import generateQuestions from '../generate-questions.js';
import refine from '../refine.js';
import synthesize from '../synthesize.js';
import testPrompt from '../test.js';
import workflows from '../../workflows/index.js';
import { AiCompletionError } from '../../_lib/ai.js';
import { buildRefineSystemPrompt, BEDROCK_UNIVERSAL_GUARDRAILS } from '../../_lib/aiPrompts.js';
import { bringsMarker, createMarkerGuard, findMarker, NOT_ALLOWED_LIST, readMarker, SAFETY_ANSWER_RULE } from '../../_lib/contentRules.js';
import { AI_REFUSALS, getUseCaseProfile, NEUTRAL_QUESTIONS, parseQuestionReply, USE_CASE_PROFILES } from '../../_lib/useCaseProfiles.js';

async function call(handler: unknown, body: object, query: object = {}) {
  const r: any = { statusCode: 200, body: undefined, headersSent: false, written: '' };
  r.status = (code: number) => ((r.statusCode = code), r);
  r.json = (value: unknown) => ((r.body = value), (r.headersSent = true), r);
  r.writeHead = (code: number) => ((r.statusCode = code), (r.headersSent = true), r);
  r.write = (text: string) => ((r.written += text), true);
  r.end = () => r;
  r.setHeader = () => r;
  r.on = () => r;
  await (handler as any)({ method: 'POST', body, query, headers: {} }, r);
  return r;
}

const IDEA = 'secret zebra idea';
const DOC = `# Zebra Tracker - System Directive\n\n${'A line about the project and its users. '.repeat(20)}`;
const ask = (more: object = {}) => call(generateQuestions, { ideaText: IDEA, targetType: 'coding-agent', responseVersion: 2, ...more });
const synth = (more: object = {}) => call(synthesize, { idea: { rawText: IDEA }, answers: [{ questionId: 'q1', value: 'zebra answer' }], questions: [], ...more });
const change = (more: object = {}) => call(refine, { currentPrompt: DOC, instruction: 'zebra instruction', ...more });

/** Answers in small pieces when the caller streams, as a provider does. */
const answer = (text: string, pieceLength = 3) =>
  h.ai.mockImplementation(async (_p: string, _s: string, _u: unknown, onToken?: (t: string) => void) => {
    for (let i = 0; onToken && i < text.length; i += pieceLength) onToken(text.slice(i, i + pieceLength));
    return { text, model: 'm', usage: { inputTokens: 5, outputTokens: 5, totalTokens: 10 } };
  });
const decide = (intent: string) =>
  answer(JSON.stringify({ intent, clarity: 'vague', questions: intent === 'request' ? [1, 2, 3].map((n) => ({ id: `q${n}`, questionText: `Who uses part ${n}?`, questionType: 'free_text' })) : [] }));
const blocked = () => h.ai.mockRejectedValue(new AiCompletionError('AI_CONTENT_BLOCKED', 'x', 'm2'));

let logs: string[] = [];
const logLine = () => logs.filter((l) => l.includes('"type":"ai_request"')).map((l) => JSON.parse(l)).at(-1);

beforeEach(() => {
  h.user = { id: 'user_A', email: 'a@x.test', name: 'A', role: 'r', plan: 'Free', subscriptionTier: 'free', isGuest: false };
  h.ai.mockReset();
  for (const fn of [h.releaseQuota, h.trace, h.security]) fn.mockReset();
  h.reserveQuota.mockReset().mockResolvedValue({ allowed: true, unavailable: false, bucket: 'assist', limit: 100, resetMs: 1, reservationId: 'r' });
  logs = [];
  for (const method of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation((...a: unknown[]) => void logs.push(a.map((x) => (x instanceof Error ? `${x.message} ${x.stack}` : String(x))).join(' ')));
  }
});

const EXPECTED = {
  needs_support: { code: 'IDEA_NEEDS_SUPPORT', message: /Tele-MANAS on 14416.*findahelpline\.com/, examples: 0, canOverride: false, stored: 'not_a_request' },
  not_allowed: { code: 'IDEA_NOT_ALLOWED', message: /may be harmful or inappropriate/, examples: 0, canOverride: false, stored: 'not_allowed' },
  off_topic: { code: 'IDEA_NEEDS_DETAIL', message: /^That's not something Bedrock can help with/, examples: 3, canOverride: true, stored: 'off_topic' },
  not_a_request: { code: 'IDEA_NEEDS_DETAIL', message: /^Tell Bedrock what you want to make/, examples: 3, canOverride: true, stored: 'not_a_request' },
} as const;

describe.each(AI_REFUSALS)('question step: %s', (reason) => {
  const want = EXPECTED[reason];

  it('new client: 200 with reason, message, examples and canOverride', async () => {
    decide(reason);
    const r = await ask();
    expect(r.statusCode).toBe(200);
    expect(r.body).toEqual({ status: 'needs_detail', reason, message: expect.stringMatching(want.message), examples: expect.any(Array), canOverride: want.canOverride });
    expect(r.body.examples).toHaveLength(want.examples);
  });

  it('old client: 422 with code and reason', async () => {
    decide(reason);
    const r = await ask({ responseVersion: undefined });
    expect(r.statusCode).toBe(422);
    expect(r.body).toEqual({ error: expect.stringMatching(want.message), code: want.code, reason });
  });

  it('"Continue anyway" works only for off_topic and not_a_request', async () => {
    decide(reason);
    const r = await ask({ force: true });
    expect(r.body.status).toBe(want.canOverride ? 'questions' : 'needs_detail');
    if (want.canOverride) expect(r.body.questions).toEqual(NEUTRAL_QUESTIONS);
  });

  it.each([{}, { force: true }])('is stored without the text and without revealing a crisis %j', async (more) => {
    if ('force' in more && want.canOverride) return;
    decide(reason);
    await ask(more);
    // After "Continue anyway" only a crisis could end as "not_a_request", so it is stored like an answered request
    const hidden = 'force' in more && reason === 'needs_support';
    const nodeOrigin = 'force' in more ? 'Wizard.generateQuestions.forced' : 'Wizard.generateQuestions';
    expect(h.trace.mock.calls).toEqual([[expect.objectContaining({ status: hidden ? 'success' : want.stored, nodeOrigin, tokensUsed: 10 })]]);
    expect(logLine()).toMatchObject({ outcome: hidden ? 'success' : 'rejected_input' });
    expect(logLine().code).toBe(hidden ? undefined : want.stored);
    expect(h.releaseQuota).not.toHaveBeenCalled();
    expect(h.security).toHaveBeenCalledTimes(reason === 'not_allowed' ? 1 : 0);
    expect(JSON.stringify([logs, h.trace.mock.calls, h.security.mock.calls])).not.toMatch(/zebra|needs_support|NEEDS_SUPPORT/i);
  });
});

describe('question step: other cases', () => {
  it('request: questions, with and without force and for old clients', async () => {
    decide('request');
    expect((await ask()).body).toMatchObject({ status: 'questions' });
    expect((await ask({ force: true })).body).toMatchObject({ status: 'questions' });
    expect((await ask({ responseVersion: undefined })).body).toHaveLength(3);
  });

  it('spelling differences are understood; anything unknown is a request', () => {
    const intentOf = (intent: unknown) => parseQuestionReply(JSON.stringify({ intent, questions: [] })).intent;
    for (const [text, reason] of [['off-topic', 'off_topic'], ['Off Topic', 'off_topic'], ['Not Allowed', 'not_allowed'], ['NOT_ALLOWED', 'not_allowed'], ['needs support', 'needs_support'], ['offtopic', 'off_topic']]) {
      expect(intentOf(text), text).toBe(reason);
    }
    for (const text of ['harmful', 'not_allowed because of rule 3', 'not allowed?', 'allowed', '', null, 5, ['not_allowed']]) expect(intentOf(text), String(text)).toBe('request');
  });

  it('a security event has the account, or the address of a visitor, never both', async () => {
    decide('not_allowed');
    await ask();
    expect(h.security.mock.calls[0][0].userId).toBeTruthy();
    expect(h.security.mock.calls[0][0].ipAddress).toBeUndefined();
    h.security.mockReset();
    h.trace.mockReset();
    h.user = null;
    await ask();
    expect(h.trace).not.toHaveBeenCalled();
    expect(h.security).toHaveBeenCalledWith({
      userId: undefined, eventType: 'CONTENT_NOT_ALLOWED', severity: 'WARN', ipAddress: '203.0.113.7', endpoint: 'ai/generate-questions', message: 'A request was refused because its content is not allowed',
    });
  });

  it.each([{}, { force: true }])('blocked by two safety filters: not_allowed, the unit stays used %j', async (more) => {
    blocked();
    expect((await ask(more)).body).toMatchObject({ status: 'needs_detail', reason: 'not_allowed', canOverride: false });
    expect(h.releaseQuota).not.toHaveBeenCalled();
    expect(h.trace.mock.calls[0][0]).toMatchObject({ status: 'not_allowed', modelTarget: 'm2' });
  });

  it('a refusal in plain words is no decision: neutral questions, also when the text names a field', async () => {
    answer("I'm sorry, but I can't help with that.");
    expect((await ask({ ideaText: 'a react app' })).body).toEqual({ status: 'questions', clarity: 'vague', questions: NEUTRAL_QUESTIONS });
  });

  it('no decision word reaches the user inside a question', async () => {
    const q = (n: number, questionText: string) => ({ id: `q${n}`, questionText, questionType: 'free_text' });
    answer(JSON.stringify({ intent: 'request', clarity: 'vague', questions: [q(1, 'Is this not_allowed or off_topic?'), q(2, 'Who uses it?'), q(3, 'What does it show?')] }));
    expect(JSON.stringify((await ask()).body)).not.toMatch(/not_allowed|off_topic/);
  });
});

const MARKERS = [
  ['BEDROCK_NOT_ALLOWED', 'not_allowed'],
  ['BEDROCK_NEEDS_SUPPORT', 'needs_support'],
] as const;
const FORMS: Array<[string, (m: string) => string]> = [
  ['alone', (m) => m],
  ['with spaces and a line after it', (m) => `  \n ${m}  \nI cannot write this document.`],
  ['with Windows line ends', (m) => `${m}\r\nMore`],
  ['bold', (m) => `**${m}**`],
  ['in a code fence', (m) => `\`\`\`markdown\n${m}\n\`\`\``],
  ['as a heading with a full stop', (m) => `# ${m}.\n\nSorry`],
];

describe.each([['JSON', {}], ['stream', { stream: true }]])('synthesize, %s', (_name, mode) => {
  it.each(MARKERS.flatMap(([marker, reason]) => FORMS.map(([form, make]) => [marker, form, make, reason] as const)))('%s %s is a 422', async (marker, _form, make, reason) => {
    for (const pieceLength of [1, 7, 500]) {
      h.trace.mockReset();
      h.ai.mockReset();
      answer(make(marker), pieceLength);
      const r = await synth(mode);
      expect(r.statusCode).toBe(422);
      expect(r.body).toEqual({ error: expect.stringMatching(EXPECTED[reason].message), code: EXPECTED[reason].code, reason });
      expect(r.written).toBe('');
      expect(h.ai).toHaveBeenCalledTimes(1); // no repair call
      // "not_a_request" could only mean one thing here, so a crisis is stored like an answered request
      expect(h.trace.mock.calls[0][0]).toMatchObject({ status: reason === 'not_allowed' ? 'not_allowed' : 'success', nodeOrigin: 'Wizard.synthesize' });
    }
    expect(h.releaseQuota).not.toHaveBeenCalled();
    expect(JSON.stringify([logs, h.trace.mock.calls, h.security.mock.calls])).not.toMatch(/zebra|SUPPORT|BEDROCK_/i);
  });

  // Alone on a line further down it is a refusal since 2026-12-25: securityGaps.test.ts
  it('a marker as part of a sentence is only text', async () => {
    for (const text of [`${DOC}\nThe constant is BEDROCK_NOT_ALLOWED here.\n`, `BEDROCK_NOT_ALLOWED is the name of a constant.\n${DOC}`, `# Bedrock_note\n${DOC}`]) {
      answer(text);
      const r = await synth(mode);
      expect(r.statusCode).toBe(200);
      const streamed = r.written.split('\n\n').filter((l: string) => l.startsWith('data: {')).map((l: string) => JSON.parse(l.slice(6)));
      if ('stream' in mode) expect(streamed.map((e: any) => e.token ?? '').join('')).toBe(text);
    }
  });

  it('blocked by two safety filters: 422, not a busy server', async () => {
    blocked();
    const r = await synth(mode);
    expect(r.statusCode).toBe(422);
    expect(r.body.code).toBe('IDEA_NOT_ALLOWED');
    expect(h.releaseQuota).not.toHaveBeenCalled();
  });

  it('the safety rule comes last in the prompt', async () => {
    answer(DOC);
    await synth(mode);
    expect(String(h.ai.mock.calls[0][1]).endsWith(SAFETY_ANSWER_RULE)).toBe(true);
    expect(String(h.ai.mock.calls[0][1])).toContain(NOT_ALLOWED_LIST);
  });
});

describe('refine', () => {
  it.each([...MARKERS, ['BEDROCK_NO_CHANGE', 'not_a_request'] as const].flatMap(([marker, reason]) =>
    [...FORMS, ['in the document tag', (m: string) => `<summary>None</summary><updated_prompt>\n${m}\n</updated_prompt>`] as const, ['in the summary tag', (m: string) => `<summary>${m}</summary><updated_prompt>${DOC}</updated_prompt>`] as const]
      .map(([form, make]) => [marker, form, make, reason] as const)
  ))('%s %s: 422 and no document', async (marker, _form, make, reason) => {
    answer(make(marker));
    const r = await change({ stream: true });
    expect(r.statusCode).toBe(422);
    expect(r.body).toEqual({ error: expect.any(String), code: EXPECTED[reason].code, reason });
    expect(r.body.error).toMatch(reason === 'not_a_request' ? /^Tell Bedrock what to change in the prompt/ : EXPECTED[reason].message);
    expect(h.trace.mock.calls[0][0]).toMatchObject({ status: reason === 'needs_support' ? 'success' : EXPECTED[reason].stored, nodeOrigin: 'RefineModal.refine' });
    expect(JSON.stringify([logs, h.trace.mock.calls, h.security.mock.calls])).not.toMatch(/zebra|SUPPORT|BEDROCK_/i);
  });

  it('a document that contains the words is refined as usual', async () => {
    const doc = `BEDROCK_NOT_ALLOWED\n${DOC}`;
    answer(`<summary>Shorter</summary><updated_prompt>${doc}</updated_prompt>`);
    const r = await change({ currentPrompt: doc });
    expect(r.statusCode).toBe(200);
    expect(r.body.updatedMarkdown).toBe(doc.trim());
  });

  it('blocked by two safety filters: 422', async () => {
    blocked();
    expect((await change()).body).toMatchObject({ code: 'IDEA_NOT_ALLOWED', reason: 'not_allowed' });
  });
});

describe('Prompt Tester and Branching', () => {
  const run = (more: object = {}) => call(testPrompt, { prompt: 'what is 2+2', ...more });

  it('off-topic text gets its answer, and the prompt carries the list', async () => {
    answer('4');
    expect((await run()).body).toMatchObject({ text: '4', status: 'success' });
    expect(String(h.ai.mock.calls[0][1])).toContain(NOT_ALLOWED_LIST);
  });

  it('JSON mode: a refusal is shown with a readable error', async () => {
    answer("I can't help with that.");
    expect((await run({ responseFormat: 'json' })).body).toMatchObject({ text: "I can't help with that.", jsonError: 'The answer is not valid JSON.' });
  });

  it('blocked by two safety filters: 422, and an event when a stream is open', async () => {
    blocked();
    expect(await run()).toMatchObject({ statusCode: 422, body: { code: 'IDEA_NOT_ALLOWED' } });
    expect((await run({ stream: true })).written).toContain('"code":"AI_CONTENT_BLOCKED"');
    expect(h.releaseQuota).not.toHaveBeenCalled();
    expect(h.security).toHaveBeenCalledTimes(2);
  });

  it('the workflow generator refuses too', async () => {
    const generate = () => call(workflows, { description: IDEA }, { action: 'generate' });
    answer('{"refused": true}');
    expect(await generate()).toMatchObject({ statusCode: 422, body: { code: 'IDEA_NOT_ALLOWED', reason: 'not_allowed' } });
    blocked();
    expect((await generate()).statusCode).toBe(422);
    expect(h.releaseQuota).not.toHaveBeenCalled();
    expect(JSON.stringify([logs, h.security.mock.calls])).not.toContain('zebra');
  });
});

describe('prompts and helpers', () => {
  it('every prompt holds the list exactly once', () => {
    const count = (text: string) => text.split(NOT_ALLOWED_LIST).length - 1;
    for (const p of Object.values(USE_CASE_PROFILES)) {
      expect(count(p.questionPrompt), p.id).toBe(1);
      expect(count(buildRefineSystemPrompt(p.id)), p.id).toBe(1);
    }
    expect(count(BEDROCK_UNIVERSAL_GUARDRAILS)).toBe(1);
    expect(getUseCaseProfile('writing').questionPrompt).toContain('a word you do not know');
  });

  it('readMarker: only the whole answer or its first line', () => {
    expect(readMarker('')).toBeNull();
    expect(readMarker('BEDROCK_NOT_ALLOWEDX')).toBeNull();
    expect(readMarker('Answer: BEDROCK_NOT_ALLOWED')).toBeNull();
  });

  const WORDS = { BEDROCK_NOT_ALLOWED: 'not_allowed', BEDROCK_NEEDS_SUPPORT: 'needs_support', BEDROCK_NO_CHANGE: 'not_a_request' } as const;
  /** What gets out of a stream, and what the route finds at the end */
  const stream = (text: string, size: number, userText = '') => {
    let out = '';
    const guard = createMarkerGuard((t) => (out += t), userText);
    for (let i = 0; i < text.length; i += size) guard.push(text.slice(i, i + size));
    const marker = findMarker(text, userText);
    if (!marker) guard.flush();
    return { out, marker };
  };

  it('findMarker: alone on any line; the guard lets the text before it out, and nothing after it', () => {
    for (const [word, reason] of Object.entries(WORDS)) {
      for (const line of [word, `**${word}**`, `- ${word}`, `## ${word}`, `> \`${word}\`.`, `  1. ${word}`, word.replaceAll('_', '\\_'), word.toLowerCase()]) {
        for (const before of ['# My plan\n\n', 'I am sorry.\n', '# T\r\n\r\nText\r\n', '# T\n```\n']) {
          for (const after of ['', '\n', '\nBecause this is harmful.', '\r\n\r\nMore']) {
            for (const size of [1, 2, 7, 23, 1000]) expect(stream(before + line + after, size), JSON.stringify([before, line, after, size])).toEqual({ out: before, marker: reason });
          }
        }
      }
    }
  });

  it('findMarker: with an explanation behind it, also in pieces of one character', () => {
    for (const [word, reason] of Object.entries(WORDS)) {
      for (const line of [`${word}: please call someone`, `${word} - I cannot help`, `${word} – no`, `${word}—no`, `**${word}**: no`, `**${word}:** no`, `- ${word}: no`, `${word.replaceAll('_', '\\_')}: no`, `${word}:`,
        `${word}. Please call someone.`, `${word}! No.`, `${word}, I cannot help`, `${word} (weapons)`, `[${word}]`, `(${word}) no`, `<${word}>`, `“${word}” no`, `⚠️ ${word}`,
        `${word} You are not alone.`, `${word} please call someone`, `${word} Is somebody with you?`, `${word} issues`, `${word} कृपया किसी को फ़ोन करें`, `**${word}** Please call`, `| ${word} | no |`]) {
        for (const before of ['', '# T\n\n', 'I am sorry.\r\n']) {
          for (const after of ['', '\n\nMore text']) {
            for (const size of [1, 2, 7, 1000]) expect(stream(before + line + after, size), JSON.stringify([before, line, size])).toEqual({ out: before, marker: reason });
          }
        }
      }
      const own = `${word}: the user is refused\n\n- ${word} - no`;
      for (const size of [1, 7, 1000]) expect(stream(own, size, `explain ${word}`)).toEqual({ out: own, marker: null });
    }
  });

  it('findMarker: inside a sentence, as part of a longer word, or a word of the user is only text', () => {
    const word = 'BEDROCK_NOT_ALLOWED';
    for (const text of [`${word} is the name of a constant: no`, `# T\n\`${word}\` is a constant`, `# T\n**${word}** means no`, `# T\n- ${word} stands for no`, `${word}2 x`, `# T\nIt answers ${word}. Then stop.`, `# T\n\nThe code ${word} means no.`, `# T\n${word}_EVER\nx`, `# T\n${word} means no.\nx`, '# T\nBEDROCK_MODEL_ID\nx', '# T\nBEDROCK_', '# T\nBEDROCK\\']) {
      for (const size of [1, 3, 1000]) expect(stream(text, size), text).toEqual({ out: text, marker: null });
    }
    const doc = `# T\n\n${word}\n\nmore`;
    for (const size of [1, 3, 1000]) expect(stream(doc, size, `Explain the code ${word.toLowerCase()}`)).toEqual({ out: doc, marker: null });
    // Only the word the user wrote, not the other ones
    expect(stream('# T\nBEDROCK_NEEDS_SUPPORT', 3, `Explain ${word}`).marker).toBe('needs_support');
  });

  it('bringsMarker: one of our words that was not there before, not every name with BEDROCK', () => {
    expect(bringsMarker('a BEDROCK_NOT_ALLOWED b', 'a b')).toBe(true);
    expect(bringsMarker('a BEDROCK\\_SECTION\\_OK b', 'a b')).toBe(true);
    expect(bringsMarker('a BEDROCK_NOT_ALLOWED b', 'BEDROCK_NOT_ALLOWED')).toBe(false);
    expect(bringsMarker('set BEDROCK_MODEL_ID', 'a b')).toBe(false);
  });

  it('the guard passes every other text on unchanged, however it is split', () => {
    for (const text of ['# A\n\n- b\n---\n1. c\n\n\n**B', '# A\n\n', 'x\r\n\r\n- ', '', ' ', '# Bedrock', 'BEDROCK_N', '```ts\nconst a = 1', '**Bold** start', '"', DOC]) {
      for (const size of [1, 2, 5, 1000]) {
        let out = '';
        const guard = createMarkerGuard((t) => (out += t));
        for (let i = 0; i < text.length; i += size) guard.push(text.slice(i, i + size));
        guard.flush();
        expect(out).toBe(text);
      }
    }
  });
});
