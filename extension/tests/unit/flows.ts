import type { Question } from '../../src/api/schemas';
import { home, type Asked, type Flow, type FlowOf, type Recent } from '../../src/app/state';
import { ID } from './samples';

/** One state of every kind, with the same idea and questions. */
export const IDEA = 'a plant app';
export const questions: Question[] = [
  { id: 'q1', text: 'Where?', kind: 'one', options: ['Web', 'Phone', 'Not sure, choose for me'] },
  { id: 'q2', text: 'Who?', kind: 'many', options: ['Me', 'Family', 'Not sure, choose for me'] },
  { id: 'q3', text: 'What else?', kind: 'text', options: [] },
];
export const asked: Asked = { idea: IDEA, mode: 'coding_agent', questions, answers: { q1: 'Web' } };
export const recent: Recent = { id: ID, at: 5, idea: 'an old idea', mode: 'no_code', prompt: '# Old', ending: 'stopped' };

export const states = {
  home: home('coding_agent', IDEA),
  loadingQuestions: { screen: 'loadingQuestions', idea: IDEA, mode: 'coding_agent', force: false },
  refused: { screen: 'refused', idea: IDEA, mode: 'coding_agent', refusal: { reason: 'not_a_request', examples: ['x'], canOverride: true }, asked: null },
  question: { screen: 'question', ...asked, index: 0, returnTo: 'next', typed: '' },
  review: { screen: 'review', ...asked },
  writing: { screen: 'writing', ...asked, partial: '', checking: false, stalled: false },
  interrupted: { screen: 'interrupted', ...asked, partial: '# Pl' },
  result: { screen: 'result', ...asked, id: ID, prompt: '# Plants', ending: 'finished', opened: false, summary: '', earlier: [], instruction: '', problem: null, refusal: null },
  refining: { screen: 'refining', ...asked, id: ID, prompt: '# Plants', ending: 'finished', opened: false, summary: '', earlier: [], instruction: 'shorter', problem: null, refusal: null },
  error: { screen: 'error', from: { screen: 'loadingQuestions', idea: IDEA, mode: 'coding_agent', force: false }, error: { code: 'TIMEOUT' } },
} satisfies { [S in Flow['screen']]: FlowOf<S> };
