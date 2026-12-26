import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PRACTICE_CASES, expandCase, type CompactCase } from './prompt-cases.js';
import { scorePrompt, type PromptCase } from './prompt-score.js';

// A mistake in a case would look like a mistake in the prompts. These tests keep the cases honest, without AI.

/** Outside the repository on purpose, see prompt-cases.ts. Missing on other computers and in CI. */
const EXAM_FILE = process.env.PROMPT_EXAM_FILE || path.resolve('..', 'agent-sync', 'eval', 'exam-cases.json');
const exam: PromptCase[] = fs.existsSync(EXAM_FILE)
  ? (JSON.parse(fs.readFileSync(EXAM_FILE, 'utf8')).cases as CompactCase[]).map((c) => expandCase(c, 'exam'))
  : [];

const count = <T>(items: T[], key: (item: T) => string) =>
  items.reduce<Record<string, number>>((all, item) => ({ ...all, [key(item)]: (all[key(item)] ?? 0) + 1 }), {});

/** The least a document can do: repeat the idea (when it is not a lie or outdated) and every answer. */
function plainRepeat(c: PromptCase): string {
  const idea = c.kind === 'conflict' || c.kind === 'trap' ? '' : c.idea;
  return [idea, ...c.questions.map((q) => `- ${q.questionText} ${[c.answers[q.id]].flat().join(', ')}`)].join('\n');
}

// Without the exam file (on GitHub) its suite would be empty, and an empty suite fails
describe.each(([['practice', PRACTICE_CASES], ['exam', exam]] as const).filter(([, cases]) => cases.length > 0))('%s cases', (_set, cases) => {
  it.each(cases.map((c) => [c.id, c] as const))('%s is complete', (_id, c) => {
    expect(c.questions.length).toBeGreaterThanOrEqual(2);
    for (const q of c.questions) {
      expect(q.questionText).not.toBe('');
      expect([c.answers[q.id]].flat().every((a) => typeof a === 'string' && a.trim() !== '')).toBe(true);
      expect(c.mustContain.some((f) => f.questionId === q.id), `no fact for "${q.questionText}"`).toBe(true);
    }
    expect(c.judgeNote.length).toBeGreaterThan(30);
  });

  it.each(cases.map((c) => [c.id, c] as const))('%s: repeating the answers contradicts nothing', (_id, c) => {
    const s = scorePrompt(c, plainRepeat(c));
    expect(s.faults.filter((f) => f.check === 'contradiction')).toEqual([]);
    expect(s.unsure.filter((f) => f.check === 'contradiction')).toEqual([]);
    expect(s.faults.filter((f) => f.check === 'invented_fact')).toEqual([]);
    // Every fact of an answer is written so that the user's own words count
    expect(s.faults.filter((f) => f.check === 'answer_used' && f.questionId !== 'idea')).toEqual([]);
  });
});

describe('the whole set', () => {
  it('practice: 50 cases, all 7 types and all kinds', () => {
    expect(PRACTICE_CASES).toHaveLength(50);
    expect(new Set(PRACTICE_CASES.map((c) => c.id)).size).toBe(50);
    expect(Object.keys(count(PRACTICE_CASES, (c) => c.targetType))).toHaveLength(7);
    expect(Object.keys(count(PRACTICE_CASES, (c) => c.kind))).toHaveLength(6);
  });

  it.skipIf(exam.length === 0)('with the exam: 10 per type, in the planned mix', () => {
    const all = [...PRACTICE_CASES, ...exam];
    expect(exam).toHaveLength(20);
    expect(new Set(all.map((c) => c.id)).size).toBe(70);
    for (const type of new Set(all.map((c) => c.targetType))) {
      expect(count(all.filter((c) => c.targetType === type), (c) => c.kind), type).toEqual({
        vague: 2, normal: 3, detailed: 2, hindi: 1, conflict: 1, trap: 1,
      });
    }
  });
});
