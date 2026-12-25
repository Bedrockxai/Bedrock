import { afterEach, beforeEach, describe, expect, it, vi, type Mocked } from 'vitest';
import { ApiError, Cancelled, RefusedError } from '../../src/api/errors';
import { Panel, type Services } from '../../src/app/panel';
import { home, type Flow } from '../../src/app/state';
import { createStore } from '../../src/lib/store';
import type { Capture, CapturedText } from '../../src/messaging/protocol';
import type { Target } from '../../src/storage/drafts';
import { defaults } from '../../src/storage/settings';
import { IDEA, asked, questions, recent, states } from './flows';
import { HASH, ID, OTHER_ID, captured } from './samples';

const target: Target = { fieldId: ID, site: 'chatgpt', siteName: 'ChatGPT', hash: HASH, canInsert: true };
const settled = () => vi.advanceTimersByTimeAsync(0);

/** A request that the test answers by hand. It ends like a real one when it is stopped. */
function pending<T>() {
  const calls: { done(value: T): void; fail(error: unknown): void; signal: AbortSignal }[] = [];
  const start = (signal: AbortSignal) =>
    new Promise<T>((done, fail) => {
      signal.addEventListener('abort', () => fail(new Cancelled()));
      calls.push({ done, fail, signal });
    });
  return { calls, start };
}

let services: Mocked<Services>;
let numbers = 0;
const open = (flow: Flow = home('coding_agent'), at: Target | null = null) => new Panel(services, { flow, target: at });
/** A text from a page, every time with a new number. */
const fromPage = (given: Partial<CapturedText> = {}, about: Partial<Capture> = {}): Capture => ({
  captureId: OTHER_ID.slice(0, -4) + String(++numbers).padStart(4, '0'),
  tabId: 7,
  windowId: 1,
  captured: { ...captured, length: given.text?.length ?? captured.length, ...given },
  go: true,
  blocked: false,
  ...about,
});
const flowOf = (panel: Panel) => panel.state.get().flow;

beforeEach(() => {
  vi.useFakeTimers();
  services = {
    ask: vi.fn().mockResolvedValue(questions),
    write: vi.fn().mockResolvedValue({ text: '# Plants', cutOff: false }),
    change: vi.fn().mockResolvedValue({ prompt: '# P', summary: 'Shorter.' }),
    insert: vi.fn().mockResolvedValue({ status: 'inserted', method: 'native' }),
    undo: vi.fn().mockResolvedValue({ status: 'inserted', method: 'native' }),
    saveDraft: vi.fn().mockResolvedValue(undefined),
    addRecent: vi.fn().mockResolvedValue(true),
    settings: createStore(defaults()),
  } as unknown as Mocked<Services>;
});
afterEach(() => {
  vi.useRealTimers();
});

describe('requests', () => {
  it('asks when the idea is sent, and shows the first question', async () => {
    const panel = open(home('no_code', IDEA));
    panel.send({ type: 'submit' });
    expect(services.ask.mock.calls[0]?.[0]).toMatchObject({ idea: IDEA, mode: 'no_code', force: false });
    await settled();
    expect(flowOf(panel)).toMatchObject({ screen: 'question', index: 0, questions });
  });

  it('goes on with the questions after signing in, but never writes by itself', async () => {
    const error = { code: 'SIGNED_OUT' } as const;
    const panel = open({ ...states.error, error });
    panel.send({ type: 'signedIn' });
    await settled();
    expect(services.ask).toHaveBeenCalledOnce();
    expect(flowOf(panel)).toMatchObject({ screen: 'question', index: 0 });
    const writing = open({ ...states.error, from: states.writing, error });
    writing.send({ type: 'signedIn' });
    await settled();
    expect(services.write).not.toHaveBeenCalled();
    expect(flowOf(writing)).toMatchObject({ screen: 'review', answers: asked.answers });
  });

  it('writes, keeps the prompt in the list and in the draft', async () => {
    const panel = open(states.review);
    panel.send({ type: 'write' });
    expect(services.write.mock.calls[0]?.[0]).toMatchObject(asked);
    await settled();
    expect(flowOf(panel)).toMatchObject({ screen: 'result', prompt: '# Plants', ending: 'finished' });
    expect(services.addRecent).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ idea: IDEA, mode: 'coding_agent', prompt: '# Plants', ending: 'finished' }));
    expect(services.saveDraft).toHaveBeenLastCalledWith(expect.objectContaining({ flow: flowOf(panel) }));
  });

  it('shows growing text at most every 50 ms and stops with everything that has arrived', async () => {
    const { calls, start } = pending<never>();
    let say: (text: string) => void = () => undefined;
    services.write.mockImplementation((_, progress, signal) => {
      say = progress.onText;
      return start(signal);
    });
    const panel = open(states.review);
    const seen = new Set<string>();
    panel.state.subscribe(() => {
      const flow = flowOf(panel);
      if (flow.screen === 'writing') seen.add(flow.partial);
    });
    panel.send({ type: 'write' });
    for (let i = 1; i <= 100; i++) {
      say('x'.repeat(i * 10));
      await vi.advanceTimersByTimeAsync(5);
    }
    expect(seen.size).toBeLessThanOrEqual(11);
    panel.stop();
    expect(flowOf(panel)).toMatchObject({ screen: 'result', prompt: 'x'.repeat(1000), ending: 'stopped' });
    expect(calls[0]?.signal.aborted).toBe(true);
    say('late');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(flowOf(panel)).toMatchObject({ screen: 'result', prompt: 'x'.repeat(1000) });
  });

  it('says when nothing arrives for a long time, and can start once more', async () => {
    const { calls, start } = pending<never>();
    services.write.mockImplementation((_, progress, signal) => {
      progress.onText('# P');
      return start(signal);
    });
    const panel = open(states.review);
    panel.send({ type: 'write' });
    await vi.advanceTimersByTimeAsync(24_900);
    expect(flowOf(panel)).toMatchObject({ screen: 'writing', stalled: false });
    await vi.advanceTimersByTimeAsync(200);
    expect(flowOf(panel)).toMatchObject({ screen: 'writing', partial: '# P', stalled: true });
    panel.send({ type: 'again' });
    expect(calls.map((c) => c.signal.aborted)).toEqual([true, false]);
    expect(flowOf(panel)).toMatchObject({ screen: 'writing', partial: '', stalled: false });
  });

  it('waits longer while the server checks the text', async () => {
    services.write.mockImplementation((_, progress, signal) => {
      progress.onText('# P');
      progress.onChecking();
      return pending<never>().start(signal);
    });
    const panel = open(states.review);
    panel.send({ type: 'write' });
    await vi.advanceTimersByTimeAsync(39_000);
    expect(flowOf(panel)).toMatchObject({ checking: true, stalled: false });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(flowOf(panel)).toMatchObject({ stalled: true });
  });

  it.each<[string, unknown, object]>([
    ['a known error', new ApiError('RATE_LIMITED', { retryAfterMs: 5_000 }), { screen: 'error', from: { screen: 'writing', ...asked }, error: { code: 'RATE_LIMITED', retryAt: expect.any(Number) } }],
    ['an error after the first words', new ApiError('TIMEOUT', { partial: '# Pl' }), { screen: 'result', prompt: '# Pl', ending: 'cutOff', problem: { code: 'TIMEOUT' } }],
    ['a refusal', new RefusedError({ reason: 'not_allowed', examples: [], canOverride: false }), { screen: 'refused', asked, refusal: { reason: 'not_allowed' } }],
    ['something unknown', new TypeError('x of undefined'), { screen: 'error', error: { code: 'UNKNOWN' } }],
  ])('keeps every answer after %s', async (_, error, expected) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    services.write.mockRejectedValue(error);
    const panel = open(states.review);
    panel.send({ type: 'write' });
    await settled();
    expect(flowOf(panel)).toMatchObject(expected);
  });

  it('logs only the kind of an unknown error, never its words', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    services.ask.mockRejectedValue(new SyntaxError('Unexpected token in "my secret idea"'));
    open(states.home).send({ type: 'submit' });
    await settled();
    expect(log.mock.calls).toEqual([['Unexpected', 'SyntaxError']]);
  });

  it('forgets a request that nobody waits for any more', async () => {
    const { calls, start } = pending<typeof questions>();
    services.ask.mockImplementation((_, signal) => start(signal));
    const panel = open(states.home);
    panel.send({ type: 'submit' });
    panel.stop();
    expect(flowOf(panel)).toEqual(home('coding_agent', IDEA));
    panel.send({ type: 'submit' });
    panel.send({ type: 'start', idea: 'a cat app', mode: 'no_code', go: true });
    expect(calls.map((c) => c.signal.aborted)).toEqual([true, true, false]);
    calls[0]?.done(questions);
    await settled();
    expect(flowOf(panel)).toMatchObject({ screen: 'loadingQuestions', idea: 'a cat app' });
    calls[2]?.done(questions);
    await settled();
    expect(flowOf(panel)).toMatchObject({ screen: 'question', idea: 'a cat app' });
  });

  it('changes the prompt and keeps the old one until the new one is there', async () => {
    const { calls, start } = pending<{ prompt: string; summary: string }>();
    services.change.mockImplementation((_, signal) => start(signal));
    const panel = open(states.result);
    panel.send({ type: 'instruction', text: 'shorter' });
    panel.send({ type: 'change' });
    expect(flowOf(panel)).toMatchObject({ screen: 'refining', prompt: '# Plants' });
    calls[0]?.done({ prompt: '# P', summary: 'Shorter.' });
    await settled();
    expect(flowOf(panel)).toMatchObject({ screen: 'result', prompt: '# P', summary: 'Shorter.' });
    expect(services.addRecent).toHaveBeenLastCalledWith(expect.objectContaining({ id: ID, prompt: '# P' }));
    panel.send({ type: 'undoChange' });
    expect(services.addRecent).toHaveBeenLastCalledWith(expect.objectContaining({ id: ID, prompt: '# Plants' }));
  });
});

describe('the draft', () => {
  it('is kept at once after every step and twice a second while text changes', async () => {
    const panel = open(states.question);
    for (const text of ['a', 'ab', 'abc']) panel.send({ type: 'typing', text });
    expect(services.saveDraft).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(500);
    expect(services.saveDraft).toHaveBeenCalledExactlyOnceWith({ flow: expect.objectContaining({ typed: 'abc' }), target: null });
    panel.send({ type: 'pick', value: 'Phone' });
    panel.send({ type: 'next' });
    expect(services.saveDraft).toHaveBeenCalledTimes(3);
    expect(services.saveDraft.mock.lastCall?.[0]?.flow).toMatchObject({ index: 1, answers: { q1: 'Phone' } });
  });

  it('is dropped when nothing is left in it', () => {
    open(states.question).send({ type: 'new' });
    expect(services.saveDraft).toHaveBeenLastCalledWith(null);
  });

  it('is called saved only when it is', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const panel = open();
    services.saveDraft.mockRejectedValue(new Error('no'));
    panel.send({ type: 'draft', text: 'a' });
    await vi.advanceTimersByTimeAsync(500);
    expect(panel.state.get().saved).toBe(false);
    services.saveDraft.mockResolvedValue(undefined);
    await panel.save();
    expect(panel.state.get().saved).toBe(true);
  });
});

describe('a text from a page', () => {
  it('starts the questions with the mode that was used last on that site', async () => {
    const panel = open();
    panel.receive(fromPage({ text: ` ${IDEA} `, site: 'v0', siteName: 'v0' }));
    expect(services.ask.mock.calls[0]?.[0]).toMatchObject({ idea: IDEA, mode: 'coding_agent' });
    expect(panel.state.get().target).toMatchObject({ siteName: 'v0', hash: HASH });
    panel.send({ type: 'new' });
    panel.send({ type: 'mode', mode: 'no_code' });
    panel.receive(fromPage({ text: 'another', site: 'v0', siteName: 'v0' }));
    expect(services.ask.mock.calls[1]?.[0]).toMatchObject({ mode: 'no_code' });
    expect(services.settings.get().modes).toEqual({ v0: 'no_code' });
  });

  it('is used once, also when it comes twice', () => {
    const panel = open();
    const capture = fromPage();
    panel.receive(capture);
    panel.receive(capture);
    expect(services.ask).toHaveBeenCalledOnce();
  });

  it('only fills the box when the person just opened the panel', () => {
    const panel = open();
    panel.receive(fromPage({ text: 'Dear Sam,' }, { go: false }));
    expect(flowOf(panel)).toMatchObject({ screen: 'home', draft: 'Dear Sam,' });
    expect(services.ask).not.toHaveBeenCalled();
    panel.receive(fromPage({ text: 'Dear Kim,' }, { go: false }));
    expect(flowOf(panel)).toMatchObject({ draft: 'Dear Sam,' });
  });

  it.each<[string, Partial<CapturedText>]>([
    ['the box is empty', { text: '', length: 0 }],
    ['the box holds only spaces', { text: ' \n' }],
    ['the box holds our own prompt', { text: '# Plants', ours: true }],
    ['it is the same idea', { text: IDEA }],
  ])('goes on with the new box when %s', (_, given) => {
    const panel = open(states.review, target);
    panel.receive(fromPage({ ...given, fieldId: OTHER_ID, site: 'claude', siteName: 'Claude' }));
    expect(flowOf(panel)).toBe(states.review);
    expect(panel.state.get()).toMatchObject({ waiting: null, target: { fieldId: OTHER_ID, siteName: 'Claude' } });
  });

  it('goes on with an idea that was already asked about, and tries again after a failure', () => {
    const panel = open({ ...states.home, asked: { ...asked, index: 1 } });
    panel.receive(fromPage({ text: IDEA }));
    expect(flowOf(panel)).toMatchObject({ screen: 'question', index: 1 });
    const failed = open(states.error);
    failed.receive(fromPage({ text: IDEA }));
    expect(flowOf(failed)).toMatchObject({ screen: 'loadingQuestions' });
  });

  it('asks first when something unfinished is open', () => {
    const panel = open(states.question, target);
    panel.receive(fromPage({ text: 'a cat app', fieldId: OTHER_ID }));
    expect(flowOf(panel)).toBe(states.question);
    expect(panel.state.get().waiting).not.toBeNull();
    panel.decide(false);
    expect(panel.state.get()).toMatchObject({ waiting: null, flow: states.question, target: { fieldId: ID } });
    panel.receive(fromPage({ text: 'a cat app', fieldId: OTHER_ID }));
    panel.decide(true);
    expect(panel.state.get()).toMatchObject({ waiting: null, flow: { screen: 'loadingQuestions', idea: 'a cat app' }, target: { fieldId: OTHER_ID } });
  });

  it('replaces a finished prompt only when it is kept somewhere', async () => {
    services.addRecent.mockResolvedValue(false);
    const panel = open(states.review);
    panel.send({ type: 'write' });
    await settled();
    panel.receive(fromPage({ text: 'a cat app' }));
    expect(panel.state.get().waiting).not.toBeNull();
    panel.decide(false);
    panel.copied();
    panel.receive(fromPage({ text: 'a cat app' }));
    expect(flowOf(panel)).toMatchObject({ screen: 'loadingQuestions', idea: 'a cat app' });
  });

  it('says so when it is too long even to be passed on', () => {
    const panel = open();
    panel.receive(fromPage({ text: '', length: 250_000 }));
    expect(flowOf(panel)).toMatchObject({ screen: 'home', problem: { code: 'TOO_LONG', count: 250_000 } });
  });

  it('notes a page where extensions do not work', () => {
    const panel = open();
    panel.receive(fromPage({}, { captured: null, blocked: true }));
    expect(panel.state.get()).toMatchObject({ blocked: true, target: null, flow: { screen: 'home' } });
  });
});

describe('the box in the page', () => {
  it('gets the prompt and can get its old text back', async () => {
    const panel = open(states.result, target);
    expect(await panel.insert()).toBe('inserted');
    expect(services.insert).toHaveBeenCalledWith({ fieldId: ID, expectedHash: HASH, text: '# Plants', force: false });
    expect(panel.state.get().inserted).toEqual({ fieldId: ID });
    expect(await panel.undo()).toBe('inserted');
    expect(panel.state.get().inserted).toBeNull();
    expect(await panel.undo()).toBe('missing');
  });

  it('is left alone when its text has changed, until the person says so', async () => {
    const panel = open(states.result, target);
    services.insert.mockResolvedValueOnce({ status: 'changed' });
    expect(await panel.insert()).toBe('changed');
    expect(panel.state.get()).toMatchObject({ inserted: null, target });
    expect(await panel.insert(true)).toBe('inserted');
    expect(services.insert.mock.lastCall?.[0]).toMatchObject({ force: true });
  });

  it('is forgotten when it is gone', async () => {
    const panel = open(states.result, target);
    services.insert.mockResolvedValueOnce({ status: 'missing' });
    expect(await panel.insert()).toBe('missing');
    expect(panel.state.get().target).toBeNull();
    const other = open(states.result, target);
    await other.insert();
    other.lose(OTHER_ID);
    expect(other.state.get().target).toEqual(target);
    other.lose(ID);
    expect(other.state.get().target).toBeNull();
  });

  it('counts as failed when the page does not answer', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    services.insert.mockRejectedValue(new Error('gone'));
    expect(await open(states.result, target).insert()).toBe('failed');
  });

  it('gets nothing while there is no prompt', async () => {
    expect(await open(states.review, target).insert()).toBe('missing');
    expect(services.insert).not.toHaveBeenCalled();
  });
});

it('knows when leaving would lose something', async () => {
  expect(open().wouldLose()).toBe(false);
  expect(open(states.question).wouldLose()).toBe(true);
  const panel = open(states.review);
  services.addRecent.mockResolvedValue(false);
  panel.send({ type: 'write' });
  await settled();
  expect(panel.wouldLose()).toBe(true);
  panel.copied();
  expect(panel.wouldLose()).toBe(false);
  // A finished prompt from an earlier visit is in the list, unless nothing is kept
  expect(open(states.result).wouldLose()).toBe(false);
  services.settings.set({ ...defaults(), keepDrafts: false });
  expect(open(states.result).wouldLose()).toBe(true);
});

it('opens a prompt from the list without putting it there again', async () => {
  const panel = open();
  panel.send({ type: 'open', recent });
  expect(flowOf(panel)).toMatchObject({ screen: 'result', prompt: '# Old' });
  expect(services.addRecent).not.toHaveBeenCalled();
  panel.receive(fromPage({ text: 'a cat app' }));
  expect(flowOf(panel)).toMatchObject({ screen: 'loadingQuestions' });
});
