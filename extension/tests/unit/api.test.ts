import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createClient } from '../../src/api/client';
import { ApiError, Cancelled, RefusedError } from '../../src/api/errors';
import { askQuestions } from '../../src/api/questions';
import { changePrompt } from '../../src/api/refine';
import { NOT_SURE, type Question } from '../../src/api/schemas';
import { MAX_PROMPT, writePrompt, type WriteInput } from '../../src/api/synthesize';
import { bodyOf, cut } from './streams';

const load = vi.fn<typeof fetch>();
const token = vi.fn<(refused?: string) => Promise<string | null>>();
let connected = true;
const client = createClient({ origin: 'https://bedrockxai.com', version: '1.0.0', token, fetch: load, online: () => connected });
const signal = () => new AbortController().signal;
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const sse = (body: ReadableStream<Uint8Array>) => new Response(body, { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } });
const events = (...list: unknown[]) => list.map((e) => `data: ${typeof e === 'string' ? e : JSON.stringify(e)}\n\n`);
const sent = (call = 0) => ({ url: load.mock.calls[call]?.[0], init: load.mock.calls[call]?.[1], body: JSON.parse(String(load.mock.calls[call]?.[1]?.body ?? 'null')) as unknown });
/** The error, so that every part of it can be looked at. */
const errorOf = async (work: Promise<unknown>): Promise<unknown> => work.then(() => 'no error', (e: unknown) => e);

beforeEach(() => {
  connected = true;
  token.mockResolvedValue(null);
});

const IDEA = { idea: '  an app that reminds me to water my plants ', mode: 'coding_agent', force: false } as const;

describe('asking for questions', () => {
  it('reads the recorded answer of the real server', async () => {
    load.mockResolvedValue(new Response(readFileSync('tests/fixtures/api/questions.json', 'utf8')));
    const questions = await askQuestions(client, IDEA, signal());
    expect(questions).toHaveLength(3);
    expect(questions[0]).toEqual({
      id: 'q1',
      text: 'Where do you want to use this plant reminder app?',
      kind: 'one',
      options: ['Mobile app for iOS and Android', 'Web browser application', 'Simple Telegram or Discord bot', NOT_SURE],
    });
  });

  it('sends the idea and nothing about the page, the person or cookies', async () => {
    load.mockResolvedValue(json({ status: 'questions', questions: [] }));
    await askQuestions(client, IDEA, signal());
    const { url, init, body } = sent();
    expect(url).toBe('https://bedrockxai.com/api/ai/generate-questions');
    expect(body).toEqual({ ideaText: 'an app that reminds me to water my plants', targetType: 'coding_agent', responseVersion: 2, force: false });
    expect(init).toMatchObject({ method: 'POST', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store' });
    expect(init?.headers).toEqual({ Accept: 'application/json', 'Content-Type': 'application/json', 'X-Bedrock-Client': 'extension/1.0.0' });
  });

  it('accepts no questions, unknown fields and every kind of question', async () => {
    load.mockResolvedValueOnce(json({ status: 'questions', clarity: 'clear', questions: [] }));
    expect(await askQuestions(client, IDEA, signal())).toEqual([]);
    load.mockResolvedValueOnce(
      json({
        status: 'questions',
        understanding: { goal: 'x' },
        questions: [
          { id: 1, questionText: ' Which? ', questionType: 'multi_select', options: ['A', ' B ', 'A', ''] },
          { id: 'b', questionText: 'What?', questionType: 'free_text', options: ['x'] },
          { id: 'c', questionText: 'How?', questionType: 'single_select', options: null },
          { id: 'd', questionText: 'When?', options: ['Not sure', 'Now'] },
          { id: 'd', questionText: 'Twice?', options: ['A'] },
        ],
      }),
    );
    expect(await askQuestions(client, IDEA, signal())).toEqual<Question[]>([
      { id: '1', text: 'Which?', kind: 'many', options: ['A', 'B', NOT_SURE] },
      { id: 'b', text: 'What?', kind: 'text', options: [] },
      { id: 'c', text: 'How?', kind: 'text', options: [] },
      { id: 'd', text: 'When?', kind: 'one', options: ['Now', 'Not sure'] },
    ]);
  });

  it('tells a refusal from a fault', async () => {
    load.mockResolvedValue(json({ status: 'needs_detail', reason: 'greeting', message: 'x', examples: ['a', 'b', 'c', 'd'], canOverride: false }));
    const error = await errorOf(askQuestions(client, { ...IDEA, idea: 'hii' }, signal()));
    expect(error).toBeInstanceOf(RefusedError);
    expect(error).toMatchObject({ refusal: { reason: 'greeting', examples: ['a', 'b', 'c'], canOverride: false } });
  });

  it('checks the length itself, before anything is sent', async () => {
    expect(await errorOf(askQuestions(client, { ...IDEA, idea: '   ' }, signal()))).toMatchObject({ code: 'EMPTY' });
    expect(await errorOf(askQuestions(client, { ...IDEA, idea: 'x'.repeat(4001) }, signal()))).toMatchObject({ code: 'TOO_LONG', details: { count: 4001, limit: 4000 } });
    expect(load).not.toHaveBeenCalled();
  });

  it('gets a new token once when the old one was refused, and only then', async () => {
    token.mockImplementation(async (refused) => (refused === undefined ? 'old' : 'new'));
    load.mockResolvedValueOnce(json({ error: 'x' }, 401)).mockResolvedValueOnce(json({ status: 'questions', questions: [] }));
    await askQuestions(client, IDEA, signal());
    expect(token.mock.calls).toEqual([[], ['old']]);
    expect(load.mock.calls.map(([, init]) => new Headers(init?.headers).get('authorization'))).toEqual(['Bearer old', 'Bearer new']);
    load.mockClear();
    load.mockImplementation(async () => json({ error: 'x' }, 401));
    expect(await errorOf(askQuestions(client, IDEA, signal()))).toMatchObject({ code: 'SIGNED_OUT' });
    expect(load).toHaveBeenCalledTimes(2);
    load.mockClear();
    token.mockResolvedValue(null);
    expect(await errorOf(askQuestions(client, IDEA, signal()))).toMatchObject({ code: 'SIGNED_OUT' });
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe('when the connection does not work', () => {
  const ask = (s = signal()) => errorOf(askQuestions(client, IDEA, s));

  it('does not even try without a network', async () => {
    connected = false;
    expect(await ask()).toMatchObject({ code: 'OFFLINE' });
    expect(load).not.toHaveBeenCalled();
  });

  it('tells a lost network from a server that does not answer', async () => {
    load.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await ask()).toMatchObject({ code: 'SERVER_DOWN' });
    load.mockImplementation(async () => {
      connected = false;
      throw new TypeError('Failed to fetch');
    });
    expect(await ask()).toMatchObject({ code: 'OFFLINE' });
  });

  it('does not take the page of a Wi-Fi network for an answer', async () => {
    load.mockResolvedValue(new Response('<html>Welcome to our hotel</html>', { headers: { 'Content-Type': 'text/html' } }));
    expect(await ask()).toMatchObject({ code: 'BAD_RESPONSE' });
  });

  it('gives up after a while', async () => {
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => AbortSignal.abort(new DOMException('late', 'TimeoutError')));
    load.mockImplementation(async (_, init) => {
      init?.signal?.throwIfAborted();
      return json({});
    });
    expect(await ask()).toMatchObject({ code: 'TIMEOUT' });
    expect(AbortSignal.timeout).toHaveBeenCalledWith(60_000);
  });

  it('is quiet when the person went on to something else', async () => {
    const stop = new AbortController();
    load.mockImplementation(async (_, init) => {
      stop.abort();
      init?.signal?.throwIfAborted();
      return json({});
    });
    expect(await ask(stop.signal)).toBeInstanceOf(Cancelled);
  });
});

describe('writing the prompt', () => {
  const questions: Question[] = [
    { id: 'q1', text: 'Where?', kind: 'one', options: ['Web', NOT_SURE] },
    { id: 'q2', text: 'Who?', kind: 'one', options: ['Me', NOT_SURE] },
    { id: 'q3', text: 'What?', kind: 'many', options: ['A', 'B', NOT_SURE] },
  ];
  const input: WriteInput = { idea: ' a plant app ', mode: 'coding_agent', questions, answers: { q1: 'Web', q3: ['A', 'B'] } };
  const onText = vi.fn();
  const onChecking = vi.fn();
  const write = (s = signal(), given: Partial<WriteInput> = {}) => writePrompt(client, { ...input, ...given }, { onText, onChecking }, s);

  it('reads the recorded answer of the real server', async () => {
    load.mockResolvedValue(sse(bodyOf(cut(readFileSync('tests/fixtures/api/prompt.sse', 'utf8'), 900))));
    const { text, cutOff } = await write();
    expect(cutOff).toBe(false);
    expect(text).toMatch(/^# PlantWater - Autonomous Agent Rulebook/);
    expect(text).toHaveLength(12_581);
    expect(onText).toHaveBeenCalledTimes(3095);
  });

  it('sends the questions, but no answer for the skipped one', async () => {
    load.mockResolvedValue(sse(bodyOf(events({ done: true, promptText: 'x' }))));
    await write();
    expect(sent().url).toBe('https://bedrockxai.com/api/ai/synthesize');
    expect(sent().body).toEqual({
      idea: { rawText: 'a plant app', targetType: 'coding_agent' },
      questions: [{ id: 'q1', questionText: 'Where?' }, { id: 'q2', questionText: 'Who?' }, { id: 'q3', questionText: 'What?' }],
      answers: [{ questionId: 'q1', value: 'Web' }, { questionId: 'q3', value: ['A', 'B'] }],
      stream: true,
    });
    expect(new Headers(sent().init?.headers).get('accept')).toBe('text/event-stream');
  });

  it('shows the text as it grows and takes the finished one at the end', async () => {
    load.mockResolvedValue(sse(bodyOf(events({ token: 'He' }, { token: 'llo any' }, { phase: 'checking' }, { something: 'new' }, { done: true, promptText: ' Hello ' }, '[DONE]'))));
    expect(await write()).toEqual({ text: 'Hello', cutOff: false });
    expect(onText.mock.calls).toEqual([['He'], ['Hello any']]);
    expect(onChecking).toHaveBeenCalledOnce();
  });

  it('says when the end is missing', async () => {
    load.mockResolvedValueOnce(sse(bodyOf(events({ done: true, promptText: 'half', truncated: true, message: 'x' }))));
    expect(await write()).toEqual({ text: 'half', cutOff: true });
    load.mockResolvedValueOnce(sse(bodyOf(events({ done: true, promptText: 'x'.repeat(MAX_PROMPT + 5) }))));
    expect(await write()).toEqual({ text: 'x'.repeat(MAX_PROMPT), cutOff: true });
  });

  it.each<[string, () => Response, object]>([
    ['the line closes without a word', () => sse(bodyOf(events({ token: 'He' }))), { code: 'CUT_OFF', details: { partial: 'He' } }],
    ['only [DONE] comes, which says nothing', () => sse(bodyOf(events({ token: 'He' }, '[DONE]'))), { code: 'CUT_OFF', details: { partial: 'He' } }],
    ['nothing comes at all', () => sse(bodyOf([])), { code: 'CUT_OFF', details: {} }],
    ['the connection breaks', () => sse(bodyOf(events({ token: 'He' }), new TypeError('network error'))), { code: 'SERVER_DOWN', details: { partial: 'He' } }],
    ['the AI fails in the middle', () => sse(bodyOf(events({ token: 'He' }, { error: 'x', message: 'y', code: 'AI_ALL_PROVIDERS_FAILED', retryAfterSeconds: 15 }, '[DONE]'))), { code: 'PROVIDER_DOWN', details: { partial: 'He', retryAfterMs: 15_000 } }],
    ['the server fails in the middle', () => sse(bodyOf(events({ token: 'He' }, { error: 'x', message: 'Unexpected server error.' }))), { code: 'SERVER_DOWN', details: { partial: 'He' } }],
    ['an event cannot be read', () => sse(bodyOf(events({ token: 'He' }, '{broken'))), { code: 'BAD_RESPONSE', details: { partial: 'He' } }],
    ['an event has the wrong shape', () => sse(bodyOf(events({ token: 7 }))), { code: 'BAD_RESPONSE' }],
    ['the finished text is empty', () => sse(bodyOf(events({ done: true, promptText: '' }))), { code: 'BAD_RESPONSE' }],
    ['it never stops', () => sse(bodyOf(events({ token: 'x'.repeat(MAX_PROMPT + 1) }))), { code: 'CUT_OFF', details: { partial: 'x'.repeat(MAX_PROMPT) } }],
    ['something else than a stream comes', () => json({ promptText: 'x' }), { code: 'BAD_RESPONSE' }],
    ['the allowance is used up', () => json({ code: 'FREE_TIER_QUOTA_EXCEEDED' }, 429), { code: 'QUOTA' }],
  ])('keeps the text when %s, and never asks twice', async (_, response, expected) => {
    load.mockImplementation(async () => response());
    const error = await errorOf(write());
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject(expected);
    expect(load).toHaveBeenCalledOnce();
  });

  it('does not keep text that was refused afterwards', async () => {
    load.mockResolvedValue(sse(bodyOf(events({ token: 'He' }, { error: 'x', code: 'AI_CONTENT_BLOCKED' }, '[DONE]'))));
    const error = await errorOf(write());
    expect(error).toBeInstanceOf(RefusedError);
    expect(JSON.stringify(error)).not.toContain('He');
  });

  it('stops at once', async () => {
    const stop = new AbortController();
    load.mockResolvedValue(sse(bodyOf(events({ token: 'He' }), 'stay open')));
    onText.mockImplementation(() => stop.abort());
    expect(await errorOf(write(stop.signal))).toBeInstanceOf(Cancelled);
  });

  it('is not sent again after a refused token, but gets a new one for the next press', async () => {
    token.mockImplementation(async (refused) => (refused === undefined ? 'old' : 'new'));
    load.mockImplementation(async () => json({ error: 'x' }, 401));
    expect(await errorOf(write())).toMatchObject({ code: 'UNKNOWN' });
    expect(token).toHaveBeenLastCalledWith('old');
    expect(load).toHaveBeenCalledOnce();
  });

  it('asks the person to sign in when there is no other token', async () => {
    token.mockImplementation(async (refused) => (refused === undefined ? 'old' : null));
    load.mockImplementation(async () => json({ error: 'x' }, 401));
    expect(await errorOf(write())).toMatchObject({ code: 'SIGNED_OUT' });
    token.mockImplementation(async (refused) => {
      if (refused !== undefined) throw new ApiError('SIGNED_OUT');
      return 'old';
    });
    expect(await errorOf(write())).toMatchObject({ code: 'SIGNED_OUT' });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('refuses an answer that the server would not take', async () => {
    expect(await errorOf(write(signal(), { answers: { q1: 'x'.repeat(1001), q3: ['A', 'B'] } }))).toMatchObject({ code: 'TOO_LONG', details: { count: 1001, limit: 1000 } });
    expect(load).not.toHaveBeenCalled();
  });
});

describe('changing the prompt', () => {
  const change = (given: object = {}) => changePrompt(client, { prompt: 'old', instruction: ' make it shorter ', mode: 'no_code', ...given }, signal());

  it('returns the new prompt and what was done', async () => {
    load.mockResolvedValue(json({ updatedMarkdown: ' new\n', summary: ' Shorter. ', modelTarget: 'x' }));
    expect(await change()).toEqual({ prompt: 'new', summary: 'Shorter.' });
    expect(sent()).toMatchObject({ url: 'https://bedrockxai.com/api/ai/refine', body: { currentPrompt: 'old', instruction: 'make it shorter', targetType: 'no_code' } });
  });

  it.each([
    [{ instruction: ' ' }, { code: 'EMPTY' }],
    [{ instruction: 'x'.repeat(2001) }, { code: 'TOO_LONG', details: { count: 2001, limit: 2000 } }],
    [{ prompt: 'x'.repeat(20_001) }, { code: 'TOO_LONG', details: { count: 20_001, limit: 20_000 } }],
  ])('checks the lengths first', async (given, expected) => {
    expect(await errorOf(change(given))).toMatchObject(expected);
    expect(load).not.toHaveBeenCalled();
  });

  it('does not take an empty prompt for a change', async () => {
    load.mockResolvedValue(json({ updatedMarkdown: '', summary: 'x' }));
    expect(await errorOf(change())).toMatchObject({ code: 'BAD_RESPONSE' });
  });
});
