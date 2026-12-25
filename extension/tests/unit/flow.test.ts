import { describe, expect, it } from 'vitest';
import { resting, step, unfinished, type FlowEvent } from '../../src/app/flow';
import { Flow, home } from '../../src/app/state';
import { IDEA, asked, questions, recent, states } from './flows';
import { ID } from './samples';

const { home: atHome, loadingQuestions, refused, question, review, writing, interrupted, result, refining, error } = states;
const run = (from: Flow, ...events: FlowEvent[]) => events.reduce(step, from);
const TIMEOUT = { code: 'TIMEOUT' } as const;
const SIGNED_OUT = { code: 'SIGNED_OUT' } as const;
const REFUSAL = { reason: 'not_allowed', examples: [], canOverride: false };

/** From, what happens, to. `toMatchObject` for `to`. */
const table: [string, Flow, FlowEvent, object][] = [
  ['home: typing', atHome, { type: 'draft', text: 'x' }, { screen: 'home', draft: 'x' }],
  ['home: typing clears the message', { ...atHome, problem: { code: 'EMPTY' } }, { type: 'draft', text: 'x' }, { problem: null }],
  ['home: another mode', atHome, { type: 'mode', mode: 'no_code' }, { screen: 'home', mode: 'no_code', draft: IDEA }],
  ['home: send', home('no_code', `  ${IDEA} `), { type: 'submit' }, { screen: 'loadingQuestions', idea: IDEA, mode: 'no_code', force: false }],
  ['home: send nothing', home('no_code', ' \n'), { type: 'submit' }, { screen: 'home', draft: ' \n', problem: { code: 'EMPTY' } }],
  ['home: send too much, nothing is cut', home('no_code', 'x'.repeat(4001)), { type: 'submit' }, { screen: 'home', draft: 'x'.repeat(4001), problem: { code: 'TOO_LONG', count: 4001, limit: 4000 } }],
  ['home: send the same idea again', { ...atHome, asked: { ...asked, index: 1 } }, { type: 'submit' }, { screen: 'question', index: 1, answers: { q1: 'Web' } }],
  ['home: send the same idea after the last question', { ...atHome, asked: { ...asked, index: 3 } }, { type: 'submit' }, { screen: 'review', answers: { q1: 'Web' } }],
  ['home: send another idea', { ...atHome, draft: 'a cat app', asked: { ...asked, index: 1 } }, { type: 'submit' }, { screen: 'loadingQuestions', idea: 'a cat app' }],
  ['home: send the same idea for another tool', { ...atHome, mode: 'no_code', asked: { ...asked, index: 1 } }, { type: 'submit' }, { screen: 'loadingQuestions', mode: 'no_code' }],
  ['home: another idea with the answers from before', { ...atHome, draft: ' a cat app ', mode: 'no_code', asked: { ...asked, index: 1 } }, { type: 'keepAnswers' }, { screen: 'question', index: 1, idea: 'a cat app', mode: 'no_code', questions, answers: { q1: 'Web' } }],

  ['loading: questions arrive', loadingQuestions, { type: 'asked', questions }, { screen: 'question', index: 0, answers: {}, returnTo: 'next', questions }],
  ['loading: the idea says everything', loadingQuestions, { type: 'asked', questions: [] }, { screen: 'writing', questions: [], answers: {}, partial: '' }],
  ['loading: refused', loadingQuestions, { type: 'refused', refusal: REFUSAL }, { screen: 'refused', idea: IDEA, refusal: REFUSAL, asked: null }],
  ['loading: fails', loadingQuestions, { type: 'failed', id: ID, text: '', error: TIMEOUT }, { screen: 'error', from: loadingQuestions, error: TIMEOUT }],
  ['loading: cancel', loadingQuestions, { type: 'cancel' }, home('coding_agent', IDEA)],

  ['refused: it is an idea after all', refused, { type: 'override' }, { screen: 'loadingQuestions', idea: IDEA, force: true }],
  ['refused: edit', refused, { type: 'editIdea' }, home('coding_agent', IDEA)],
  ['refused: take an example', refused, { type: 'editIdea', text: 'x' }, home('coding_agent', 'x')],
  ['refused after the questions: they are kept', { ...refused, asked }, { type: 'editIdea' }, { screen: 'home', draft: IDEA, asked: { ...asked, index: 3 } }],

  ['question: own words, not sent yet', question, { type: 'typing', text: 'On a sm' }, { screen: 'question', index: 0, typed: 'On a sm', answers: { q1: 'Web' } }],
  ['question: choose', question, { type: 'pick', value: 'Phone' }, { screen: 'question', index: 0, answers: { q1: 'Phone' } }],
  ['question: choose nothing', question, { type: 'pick', value: [] }, { screen: 'question', index: 0, answers: {} }],
  ['question: next', question, { type: 'next' }, { screen: 'question', index: 1, answers: { q1: 'Web' }, typed: '' }],
  ['question: next after the last one', { ...question, index: 2 }, { type: 'next' }, { screen: 'review', answers: { q1: 'Web' } }],
  ['question: skip forgets the answer', question, { type: 'skip' }, { screen: 'question', index: 1, answers: {} }],
  ['question: skip the last one', { ...question, index: 2 }, { type: 'skip' }, { screen: 'review', answers: { q1: 'Web' } }],
  ['question: back', { ...question, index: 1 }, { type: 'back' }, { screen: 'question', index: 0, answers: { q1: 'Web' } }],
  ['question: back from the first one keeps the idea and the questions', question, { type: 'back' }, { screen: 'home', draft: IDEA, asked: { ...asked, index: 0 } }],
  ['question: one answer changed from the overview', { ...question, returnTo: 'review' }, { type: 'next' }, { screen: 'review' }],
  ['question: skip from the overview', { ...question, returnTo: 'review' }, { type: 'skip' }, { screen: 'review', answers: {} }],
  ['question: back to the overview', { ...question, returnTo: 'review' }, { type: 'back' }, { screen: 'review', answers: { q1: 'Web' } }],
  ['question: own words come back for another look', { ...question, index: 1, answers: { q1: 'On a watch' } }, { type: 'back' }, { index: 0, typed: 'On a watch' }],

  ['review: change an answer', review, { type: 'edit', index: 1 }, { screen: 'question', index: 1, returnTo: 'review' }],
  ['review: edit the idea', review, { type: 'editIdea' }, { screen: 'home', draft: IDEA, asked: { ...asked, index: 3 } }],
  ['review: back', review, { type: 'back' }, { screen: 'question', index: 2, returnTo: 'next' }],
  ['review: write', review, { type: 'write' }, { ...writing }],

  ['writing: text', { ...writing, stalled: true }, { type: 'text', text: '# P' }, { screen: 'writing', partial: '# P', stalled: false }],
  ['writing: being checked', { ...writing, partial: '# P' }, { type: 'checking' }, { screen: 'writing', partial: '# P', checking: true }],
  ['writing: silence', writing, { type: 'stalled' }, { screen: 'writing', stalled: true }],
  ['writing: once more after the silence', { ...writing, partial: '# P', stalled: true }, { type: 'again' }, { ...writing }],
  ['writing: finished', { ...writing, partial: '# P' }, { type: 'written', id: ID, text: '# Plants', cutOff: false }, { ...result }],
  ['writing: finished without its end', writing, { type: 'written', id: ID, text: '# Pl', cutOff: true }, { screen: 'result', prompt: '# Pl', ending: 'cutOff', problem: null }],
  ['writing: stop', writing, { type: 'stopped', id: ID, text: '# Pl' }, { screen: 'result', prompt: '# Pl', ending: 'stopped', answers: { q1: 'Web' } }],
  ['writing: stop with no text yet', writing, { type: 'stopped', id: ID, text: '' }, { ...review }],
  ['writing: stop with no text and no questions', { ...writing, questions: [], answers: {} }, { type: 'stopped', id: ID, text: '' }, home('coding_agent', IDEA)],
  ['writing: error in the middle keeps the text', writing, { type: 'failed', id: ID, text: '# Pl', error: TIMEOUT }, { screen: 'result', prompt: '# Pl', ending: 'cutOff', problem: TIMEOUT }],
  ['writing: the line closed', writing, { type: 'failed', id: ID, text: '# Pl', error: { code: 'CUT_OFF' } }, { screen: 'result', ending: 'cutOff', problem: null }],
  ['writing: error before the first word', { ...writing, checking: true, stalled: true }, { type: 'failed', id: ID, text: '', error: TIMEOUT }, { screen: 'error', from: writing, error: TIMEOUT }],
  ['writing: refused after the first words, the text goes', { ...writing, partial: '# Pl' }, { type: 'refused', refusal: REFUSAL }, { screen: 'refused', refusal: REFUSAL, asked }],
  ['writing: refused without questions', { ...writing, questions: [], answers: {} }, { type: 'refused', refusal: REFUSAL }, { screen: 'refused', asked: null }],

  ['interrupted: continue', interrupted, { type: 'write' }, { ...writing }],
  ['interrupted: start over keeps the idea', interrupted, { type: 'startOver' }, home('coding_agent', IDEA)],
  ['interrupted: keep it', interrupted, { type: 'keep', id: ID }, { screen: 'result', id: ID, prompt: '# Pl', ending: 'stopped' }],

  ['result: type a change', { ...result, problem: TIMEOUT, refusal: REFUSAL }, { type: 'instruction', text: 'shorter' }, { screen: 'result', instruction: 'shorter', problem: null, refusal: null }],
  ['result: ask for the change', { ...result, instruction: 'shorter' }, { type: 'change' }, { ...refining }],
  ['result: write it again', { ...result, ending: 'stopped' }, { type: 'write' }, { ...writing }],
  ['result: back to the answers', result, { type: 'back' }, { ...review }],
  ['result: edit the idea', result, { type: 'editIdea' }, { screen: 'home', draft: IDEA, asked: { ...asked, index: 3 } }],

  ['refining: done', refining, { type: 'changed', prompt: '# P', summary: 'Shorter.' }, { screen: 'result', prompt: '# P', summary: 'Shorter.', instruction: '', earlier: [{ prompt: '# Plants', summary: '', ending: 'finished' }] }],
  ['refining: fails, nothing is lost', refining, { type: 'failed', id: ID, text: '', error: TIMEOUT }, { screen: 'result', prompt: '# Plants', instruction: 'shorter', problem: TIMEOUT }],
  ['refining: refused, nothing is lost', refining, { type: 'refused', refusal: REFUSAL }, { screen: 'result', prompt: '# Plants', instruction: 'shorter', refusal: REFUSAL }],
  ['refining: stop', refining, { type: 'cancel' }, { ...result, instruction: 'shorter' }],

  ['error: try the questions again', error, { type: 'retry' }, { ...loadingQuestions }],
  ['error: back to the idea', error, { type: 'back' }, home('coding_agent', IDEA)],
  ['error: write again with every answer', { ...error, from: writing }, { type: 'retry' }, { ...writing }],
  ['error: back to the answers', { ...error, from: writing }, { type: 'back' }, { ...review }],

  ['signed in: the questions come by themselves', { ...error, error: SIGNED_OUT }, { type: 'signedIn' }, { ...loadingQuestions }],
  ['signed in: writing waits for the person', { ...error, from: writing, error: SIGNED_OUT }, { type: 'signedIn' }, { ...review }],
  ['signed in: writing without questions waits as well', { ...error, from: { ...writing, questions: [], answers: {} }, error: SIGNED_OUT }, { type: 'signedIn' }, home('coding_agent', IDEA)],
  ['signed in: another fault stays', error, { type: 'signedIn' }, { ...error }],
  ['signed in: the change can be sent again', { ...result, instruction: 'shorter', problem: SIGNED_OUT }, { type: 'signedIn' }, { ...result, instruction: 'shorter' }],
  ['signed in: another problem stays', { ...result, problem: TIMEOUT }, { type: 'signedIn' }, { screen: 'result', problem: TIMEOUT }],
];

describe('step', () => {
  it.each(table)('%s', (_, from, event, to) => {
    const next = step(from, event);
    expect(next).toMatchObject(to);
    // What comes out can always be kept as a draft and read back
    expect(Flow.parse(JSON.parse(JSON.stringify(next)))).toEqual(next);
  });

  it('changes nothing when an event makes no sense there', () => {
    const everything: FlowEvent[] = [
      ...new Map(table.map(([, , e]) => [e.type, e])).values(),
      { type: 'undoChange' },
      { type: 'edit', index: 9 },
    ];
    const anywhere = new Set(['new', 'start', 'open']);
    const handled = new Set(table.map(([, from, e]) => `${from.screen} ${e.type}`));
    for (const from of Object.values(states)) {
      for (const event of everything) {
        if (anywhere.has(event.type) || (handled.has(`${from.screen} ${event.type}`) && !(event.type === 'edit' && event.index === 9))) continue;
        expect(step(from, event), `${from.screen} ${event.type}`).toBe(from);
      }
    }
  });

  it.each(Object.values(states))('starts new from $screen', (from) => {
    expect(step(from, { type: 'new' })).toEqual(home('coding_agent'));
    expect(step(from, { type: 'start', idea: ' a cat app ', mode: 'no_code', go: true })).toEqual({ screen: 'loadingQuestions', idea: 'a cat app', mode: 'no_code', force: false });
    expect(step(from, { type: 'start', idea: 'a cat app', mode: 'no_code', go: false })).toEqual(home('no_code', 'a cat app'));
    expect(step(from, { type: 'open', recent })).toMatchObject({ screen: 'result', idea: 'an old idea', mode: 'no_code', prompt: '# Old', ending: 'stopped', opened: true, questions: [] });
  });

  it('shows a text from the page that is too long instead of sending or cutting it', () => {
    expect(step(atHome, { type: 'start', idea: 'x'.repeat(5000), mode: 'no_code', go: true })).toMatchObject({ screen: 'home', draft: 'x'.repeat(5000), problem: { code: 'TOO_LONG', count: 5000 } });
    expect(step(atHome, { type: 'start', idea: '', mode: 'no_code', go: false, count: 250_000 })).toMatchObject({ screen: 'home', draft: '', problem: { code: 'TOO_LONG', count: 250_000 } });
    expect(step(atHome, { type: 'start', idea: '', mode: 'no_code', go: true })).toMatchObject({ screen: 'home', draft: '', problem: { code: 'EMPTY' } });
  });

  it('does not offer to override a final refusal, or to write a prompt from the list again', () => {
    const final = { ...refused, refusal: REFUSAL };
    expect(step(final, { type: 'override' })).toBe(final);
    const old = step(atHome, { type: 'open', recent });
    expect(step(old, { type: 'write' })).toBe(old);
    expect(step(old, { type: 'back' })).toBe(old);
    expect(step(old, { type: 'editIdea' })).toEqual(home('no_code', 'an old idea'));
  });

  it('keeps the answers only for an idea that can be sent, and only when there are some', () => {
    const known = { ...atHome, asked: { ...asked, index: 1 } };
    for (const from of [atHome, { ...known, draft: ' ' }, { ...known, draft: 'x'.repeat(4001) }]) expect(step(from, { type: 'keepAnswers' })).toBe(from);
  });

  it('goes the whole way', () => {
    const end = run(
      home('coding_agent'),
      { type: 'draft', text: IDEA },
      { type: 'submit' },
      { type: 'asked', questions },
      { type: 'pick', value: 'Phone' },
      { type: 'next' },
      { type: 'pick', value: ['Me', 'Family'] },
      { type: 'next' },
      { type: 'typing', text: 'Rem' },
      { type: 'pick', value: 'Reminders' },
      { type: 'next' },
      { type: 'edit', index: 0 },
      { type: 'pick', value: 'Web' },
      { type: 'next' },
      { type: 'write' },
      { type: 'text', text: '# P' },
      { type: 'written', id: ID, text: '# Plants', cutOff: false },
    );
    expect(end).toMatchObject({ screen: 'result', prompt: '# Plants', answers: { q1: 'Web', q2: ['Me', 'Family'], q3: 'Reminders' } });
  });

  it('undoes changes one by one, at most ten', () => {
    const change = (n: number): FlowEvent[] => [{ type: 'instruction', text: 'x' }, { type: 'change' }, { type: 'changed', prompt: `v${n}`, summary: `s${n}` }];
    const twelve = run(result, ...Array.from({ length: 12 }, (_, i) => change(i + 1)).flat());
    expect(twelve).toMatchObject({ prompt: 'v12', summary: 's12' });
    const undone = run(twelve, ...Array.from({ length: 12 }, (): FlowEvent => ({ type: 'undoChange' })));
    expect(undone).toMatchObject({ prompt: 'v2', summary: 's2', earlier: [] });
    expect(run(result, ...change(1), { type: 'undoChange' })).toEqual(result);
  });
});

describe('resting', () => {
  it.each<[string, Flow, object]>([
    ['questions were on their way', loadingQuestions, home('coding_agent', IDEA)],
    ['nothing was written yet', writing, { ...review }],
    ['nothing was written yet, without questions', { ...writing, questions: [], answers: {} }, home('coding_agent', IDEA)],
    ['half of it was written', { ...writing, partial: '# Pl' }, { ...interrupted }],
    ['a change was on its way', refining, { ...result, instruction: 'shorter' }],
  ])('does not send anything again by itself: %s', (_, from, to) => expect(resting(from)).toEqual(to));

  it.each([atHome, refused, question, review, interrupted, result, error])('leaves $screen as it is', (from) => expect(resting(from)).toBe(from));
});

describe('unfinished', () => {
  it.each<[boolean, string, Flow]>([
    [false, 'an empty start', home('coding_agent')],
    [true, 'an idea in the box', atHome],
    [true, 'answers behind an empty box', { ...home('coding_agent'), asked: { ...asked, index: 1 } }],
    [true, 'a question', question],
    [true, 'the overview', review],
    [true, 'writing', writing],
    [true, 'half a prompt', interrupted],
    [true, 'a change on its way', refining],
    [false, 'a finished prompt', result],
    [false, 'a refused idea', refused],
    [true, 'a refusal after the questions', { ...refused, asked }],
    [false, 'failed questions', error],
    [true, 'failed writing after answers', { ...error, from: writing }],
  ])('%s: %s', (expected, _, from) => expect(unfinished(from)).toBe(expected));
});
