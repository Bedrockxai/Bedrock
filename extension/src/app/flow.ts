import type { UserFacingError } from '../api/errors';
import { LIMITS, type Mode, type Question, type Refusal } from '../api/schemas';
import { assertNever } from '../lib/assertNever';
import { home, type Asked, type Flow, type FlowOf, type Recent } from './state';

/** Everything that can happen. The upper part comes from the person, the lower part from the server. */
export type FlowEvent =
  | { type: 'new' }
  | { type: 'draft'; text: string }
  | { type: 'mode'; mode: Mode }
  | { type: 'submit' }
  /** The idea has new words, and the questions and answers from before still fit. */
  | { type: 'keepAnswers' }
  /** A text from a page. `go`: ask right away. `count`: its real length, when it was too long to be passed on. */
  | { type: 'start'; idea: string; mode: Mode; go: boolean; count?: number }
  | { type: 'typing'; text: string }
  | { type: 'pick'; value: string | string[] }
  | { type: 'next' }
  | { type: 'skip' }
  | { type: 'back' }
  | { type: 'edit'; index: number }
  | { type: 'editIdea'; text?: string }
  | { type: 'override' }
  | { type: 'write' }
  /** Nothing arrives any more, so the person starts the writing once more. */
  | { type: 'again' }
  | { type: 'startOver' }
  | { type: 'keep'; id: string }
  | { type: 'retry' }
  | { type: 'cancel' }
  | { type: 'instruction'; text: string }
  | { type: 'change' }
  | { type: 'undoChange' }
  | { type: 'open'; recent: Recent }
  /** Also when it happened in another window of the browser. */
  | { type: 'signedIn' }
  | { type: 'asked'; questions: Question[] }
  | { type: 'refused'; refusal: Refusal }
  | { type: 'text'; text: string }
  | { type: 'checking' }
  | { type: 'stalled' }
  | { type: 'written'; id: string; text: string; cutOff: boolean }
  | { type: 'stopped'; id: string; text: string }
  | { type: 'failed'; id: string; text: string; error: UserFacingError }
  | { type: 'changed'; prompt: string; summary: string };

const MAX_EARLIER = 10;

/** Only these four fields, whatever else the state holds. */
const only = ({ idea, mode, questions, answers }: Asked): Asked => ({ idea, mode, questions, answers });

const loading = (idea: string, mode: Mode, force = false): Flow => ({ screen: 'loadingQuestions', idea, mode, force });
const writing = (from: Asked): Flow => ({ screen: 'writing', ...only(from), partial: '', checking: false, stalled: false });

/** The question with this number, or the overview when there is none. */
function ask(from: Asked, index: number, returnTo: 'next' | 'review' = 'next'): Flow {
  const question = from.questions[index];
  if (!question) return { screen: 'review', ...only(from) };
  const answer = from.answers[question.id];
  const own = typeof answer === 'string' && !question.options.includes(answer);
  return { screen: 'question', ...only(from), index, returnTo, typed: own ? answer : '' };
}

/** Back to the idea. The questions stay known, so sending the same idea again does not ask the server again. */
const toIdea = (from: Asked, index: number, draft = from.idea): Flow => ({ ...home(from.mode, draft), asked: from.questions.length ? { ...only(from), index } : null });

/** The last place before writing where the person can change something. */
const beforeWriting = (from: Asked): Flow => (from.questions.length ? { screen: 'review', ...only(from) } : home(from.mode, from.idea));

const result = (from: Asked, id: string, prompt: string, ending: Recent['ending'], problem: UserFacingError | null = null): Flow => ({
  screen: 'result',
  ...only(from),
  id,
  prompt,
  ending,
  opened: false,
  summary: '',
  earlier: [],
  instruction: '',
  problem,
  refusal: null,
});

function begin(idea: string, mode: Mode, stay: FlowOf<'home'>, count = idea.trim().length): Flow {
  if (!count) return { ...stay, problem: { code: 'EMPTY' } };
  if (count > LIMITS.idea) return { ...stay, problem: { code: 'TOO_LONG', count, limit: LIMITS.idea } };
  return loading(idea.trim(), mode);
}

function withAnswer(s: FlowOf<'question'>, value: string | string[] | undefined): FlowOf<'question'> {
  const question = s.questions[s.index];
  if (!question) return s;
  const { [question.id]: _, ...others } = s.answers;
  return { ...s, answers: value === undefined || !value.length ? others : { ...others, [question.id]: value } };
}

/**
 * The one place that decides what comes next. It asks nobody and stores nothing, so every step can be tested. An event
 * that makes no sense where the person is changes nothing: answers of the server can arrive late.
 */
export function step(s: Flow, e: FlowEvent): Flow {
  if (e.type === 'new') return home('from' in s ? s.from.mode : s.mode);
  if (e.type === 'start') return e.go || e.count ? begin(e.idea, e.mode, home(e.mode, e.idea), e.count) : home(e.mode, e.idea);
  if (e.type === 'open') {
    const { idea, mode, id, prompt, ending } = e.recent;
    return { ...(result({ idea, mode, questions: [], answers: {} }, id, prompt, ending) as FlowOf<'result'>), opened: true };
  }
  switch (s.screen) {
    case 'home':
      return onHome(s, e);
    case 'loadingQuestions':
      if (e.type === 'asked') return e.questions.length ? ask({ idea: s.idea, mode: s.mode, questions: e.questions, answers: {} }, 0) : writing({ idea: s.idea, mode: s.mode, questions: [], answers: {} });
      if (e.type === 'refused') return { screen: 'refused', idea: s.idea, mode: s.mode, refusal: e.refusal, asked: null };
      if (e.type === 'failed') return { screen: 'error', from: s, error: e.error };
      if (e.type === 'cancel') return home(s.mode, s.idea);
      return s;
    case 'refused':
      if (e.type === 'override' && s.refusal.canOverride) return loading(s.idea, s.mode, true);
      if (e.type === 'editIdea') return s.asked ? toIdea(s.asked, s.asked.questions.length, e.text) : home(s.mode, e.text ?? s.idea);
      return s;
    case 'question':
      return onQuestion(s, e);
    case 'review':
      if (e.type === 'edit' && s.questions[e.index]) return ask(s, e.index, 'review');
      if (e.type === 'editIdea') return toIdea(s, s.questions.length, e.text);
      if (e.type === 'back') return ask(s, s.questions.length - 1);
      if (e.type === 'write') return writing(s);
      return s;
    case 'writing':
      return onWriting(s, e);
    case 'interrupted':
      if (e.type === 'write') return writing(s);
      if (e.type === 'startOver') return home(s.mode, s.idea);
      if (e.type === 'keep') return result(s, e.id, s.partial, 'stopped');
      return s;
    case 'result':
      return onResult(s, e);
    case 'refining':
      return onRefining(s, e);
    case 'error':
      if (e.type === 'retry') return s.from;
      if (e.type === 'back') return s.from.screen === 'writing' ? beforeWriting(s.from) : home(s.from.mode, s.from.idea);
      // The questions come by themselves now. Writing waits for the person, because it uses up the allowance
      if (e.type === 'signedIn' && s.error.code === 'SIGNED_OUT') return s.from.screen === 'writing' ? beforeWriting(s.from) : s.from;
      return s;
    default:
      return assertNever(s);
  }
}

function onHome(s: FlowOf<'home'>, e: FlowEvent): Flow {
  if (e.type === 'draft') return { ...s, draft: e.text, problem: null };
  if (e.type === 'mode') return { ...s, mode: e.mode };
  const idea = s.draft.trim();
  if (e.type === 'keepAnswers' && s.asked && idea && idea.length <= LIMITS.idea) return ask({ ...s.asked, idea, mode: s.mode }, s.asked.index);
  if (e.type !== 'submit') return s;
  // The same idea again: go on where the person was
  if (s.asked && s.asked.idea === idea && s.asked.mode === s.mode) return ask(s.asked, s.asked.index);
  return begin(s.draft, s.mode, s);
}

function onQuestion(s: FlowOf<'question'>, e: FlowEvent): Flow {
  const after = (next: FlowOf<'question'>): Flow => (s.returnTo === 'review' ? { screen: 'review', ...only(next) } : ask(next, s.index + 1));
  switch (e.type) {
    case 'typing':
      return { ...s, typed: e.text };
    case 'pick':
      return withAnswer(s, e.value);
    case 'next':
      return after(s);
    case 'skip':
      return after(withAnswer(s, undefined));
    case 'back':
      if (s.returnTo === 'review') return { screen: 'review', ...only(s) };
      return s.index > 0 ? ask(s, s.index - 1) : toIdea(s, 0);
    default:
      return s;
  }
}

function onWriting(s: FlowOf<'writing'>, e: FlowEvent): Flow {
  switch (e.type) {
    case 'text':
      return { ...s, partial: e.text, stalled: false };
    case 'checking':
      return { ...s, checking: true, stalled: false };
    case 'stalled':
      return { ...s, stalled: true };
    case 'again':
      return writing(s);
    case 'written':
      return result(s, e.id, e.text, e.cutOff ? 'cutOff' : 'finished');
    case 'stopped':
      return e.text ? result(s, e.id, e.text, 'stopped') : beforeWriting(s);
    case 'failed':
      // What has arrived is kept and marked, never shown as finished
      return e.text ? result(s, e.id, e.text, 'cutOff', e.error.code === 'CUT_OFF' ? null : e.error) : { screen: 'error', from: { ...s, partial: '', checking: false, stalled: false }, error: e.error };
    case 'refused':
      return { screen: 'refused', idea: s.idea, mode: s.mode, refusal: e.refusal, asked: s.questions.length ? only(s) : null };
    default:
      return s;
  }
}

function onResult(s: FlowOf<'result'>, e: FlowEvent): Flow {
  switch (e.type) {
    case 'instruction':
      return { ...s, instruction: e.text, problem: null, refusal: null };
    case 'change':
      return s.instruction.trim() ? { ...s, screen: 'refining', problem: null, refusal: null } : s;
    case 'undoChange': {
      const last = s.earlier.at(-1);
      return last ? { ...s, ...last, earlier: s.earlier.slice(0, -1), problem: null, refusal: null } : s;
    }
    case 'write':
      return s.opened ? s : writing(s);
    case 'signedIn':
      return s.problem?.code === 'SIGNED_OUT' ? { ...s, problem: null } : s;
    case 'back':
      return s.questions.length ? { screen: 'review', ...only(s) } : s;
    case 'editIdea':
      return toIdea(s, s.questions.length, e.text);
    default:
      return s;
  }
}

function onRefining(s: FlowOf<'refining'>, e: FlowEvent): Flow {
  // Whatever goes wrong, the prompt from before stays and so do the words of the person
  const stay: FlowOf<'result'> = { ...s, screen: 'result' };
  switch (e.type) {
    case 'changed': {
      const before = { prompt: s.prompt, summary: s.summary, ending: s.ending };
      return { ...stay, prompt: e.prompt, summary: e.summary, ending: 'finished', instruction: '', earlier: [...s.earlier, before].slice(-MAX_EARLIER) };
    }
    case 'failed':
      return { ...stay, problem: e.error };
    case 'refused':
      return { ...stay, refusal: e.refusal };
    case 'cancel':
      return stay;
    default:
      return s;
  }
}

/** A draft from an earlier visit. Nothing is sent again by itself: every request uses up part of the allowance. */
export function resting(s: Flow): Flow {
  if (s.screen === 'loadingQuestions') return home(s.mode, s.idea);
  if (s.screen === 'writing') return s.partial ? { screen: 'interrupted', ...only(s), partial: s.partial } : beforeWriting(s);
  if (s.screen === 'refining') return { ...s, screen: 'result' };
  return s;
}

/** True when leaving would throw away something the person has not finished. */
export function unfinished(s: Flow): boolean {
  if (s.screen === 'home') return s.draft.trim() !== '' || s.asked !== null;
  if (s.screen === 'refused') return s.asked !== null;
  if (s.screen === 'error') return s.from.screen === 'writing' && s.from.questions.length > 0;
  return s.screen !== 'result';
}
