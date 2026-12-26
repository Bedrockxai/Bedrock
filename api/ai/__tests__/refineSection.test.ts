import { beforeEach, describe, expect, it, vi } from 'vitest';

// `section` in POST /api/ai/refine: only one section may change. With faked AI answers.
const h = vi.hoisted(() => ({ ai: vi.fn(), reserveQuota: vi.fn(), releaseQuota: vi.fn(), trace: vi.fn() }));
vi.mock('../../_lib/auth.js', () => ({ authenticateRequest: async () => ({ id: 'user_A', subscriptionTier: 'free' }) }));
vi.mock('../../_lib/rateLimiter.js', () => ({ enforceRateLimit: async () => true, getClientIp: () => '203.0.113.7', getRedisClient: () => null }));
vi.mock('../../_lib/db.js', () => ({ getDb: () => async () => [], logSecurityEvent: async () => undefined }));
vi.mock('../../_lib/security.js', async (original) => ({
  ...(await original<object>()), reserveQuota: h.reserveQuota, releaseQuota: h.releaseQuota, recordExecutionTrace: async (t: unknown) => h.trace(t), checkPromptInjection: () => false,
}));
vi.mock('../../_lib/ai.js', async (original) => ({ ...(await original<object>()), executeAiCompletion: h.ai }));

import refine from '../refine.js';
import { REFINE_SECTION_RULE } from '../../_lib/aiPrompts.js';
import { changedSections, findNamedSection, splitSections } from '../../_lib/documentSections.js';
import { goodDocument } from '../../_lib/__tests__/goodDocument.js';

const DOC = goodDocument('coding_agent').replace(/\n/g, '\r\n');
const HEADING = '## 7. Strict Negative Constraints Matrix';
const NEW = `${HEADING}\n| Never do | Why |\n|---|---|\n| Store card numbers | Too risky for a salon |`;
const tags = (text: string, summary = 'Changed the rules.') => `<summary>${summary}</summary>\n<updated_prompt>\n${text}\n</updated_prompt>`;

async function run(body: object, answer: string | Error, more: object = {}) {
  h.ai.mockReset().mockImplementation(async () => {
    if (answer instanceof Error) throw answer;
    return { text: answer, model: 'm', ...more };
  });
  const r: any = { statusCode: 200, headersSent: false };
  r.status = (code: number) => ((r.statusCode = code), r);
  r.json = (value: unknown) => ((r.body = value), r);
  r.setHeader = () => r;
  r.on = () => r;
  await (refine as any)({ method: 'POST', body: { currentPrompt: DOC, instruction: 'never store card numbers', ...body }, query: {}, headers: {} }, r);
  return r;
}
const outside = (doc: string) => {
  const s = findNamedSection(doc, HEADING)!;
  return [doc.slice(0, s.start), doc.slice(s.end)];
};

beforeEach(() => {
  for (const fn of [h.releaseQuota, h.trace]) fn.mockReset();
  h.reserveQuota.mockReset().mockResolvedValue({ allowed: true, unavailable: false, bucket: 'assist', limit: 100, resetMs: 1, reservationId: 'r' });
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => undefined);
});

describe('one section', () => {
  it.each([
    ['the heading line', HEADING, tags(NEW)],
    ['the heading without "#"', HEADING.slice(3), tags(NEW)],
    ['an AI that sends the whole document', HEADING, tags(`# Other title\nchanged\n\n## 1. Role\nchanged\n\n${NEW}\n\n## 8. More\nchanged`)],
    ['an AI that adds a note', HEADING, `Here it is:\n\n${NEW}`],
  ])('%s: every other character stays', async (_name, section, answer) => {
    const r = await run({ section }, answer);
    expect(r.statusCode).toBe(200);
    expect(outside(r.body.updatedMarkdown)).toEqual(outside(DOC));
    expect(r.body.updatedMarkdown).toContain('Too risky for a salon');
    expect(r.body.changedSections).toEqual([HEADING.slice(3)]);
    expect(r.body).toMatchObject({ modelTarget: 'm', summary: expect.any(String) });
  });

  it('the AI gets the whole document, the section and the rule for one section, and less room to write', async () => {
    await run({ section: HEADING }, tags(NEW));
    const [user, system, , , , options] = h.ai.mock.calls[0];
    expect(user).toContain('## 1. Role Persona');
    expect(user).toContain(`SECTION TO CHANGE:\n${HEADING}\n`);
    expect(system.endsWith(REFINE_SECTION_RULE)).toBe(true);
    expect(system).toContain('BEDROCK_NOT_ALLOWED');
    await run({}, tags(DOC));
    expect(h.ai.mock.calls[0][1]).not.toContain('ONE SECTION');
    expect(options.maxOutputTokens).toBeLessThan(h.ai.mock.calls[0][5].maxOutputTokens);
  });

  it.each([
    ['another section', tags('## 2. Something else\nA text that does not belong here at all.')],
    ['no content', tags(HEADING)],
    ['half a code block', tags(`${HEADING}\n\`\`\`ts\nconst x = 1;`)],
    ['only words', 'I am sorry, I cannot do that today.'],
    ['nothing', ''],
  ])('%s never reaches the document', async (_name, answer) => {
    const r = await run({ section: HEADING }, answer);
    expect(r.statusCode).toBe(503);
    expect(r.body).not.toHaveProperty('updatedMarkdown');
    expect(r.body.message).toMatch(/Your document is unchanged/);
    expect(h.releaseQuota).not.toHaveBeenCalled();
  });

  it.each([['BEDROCK_NOT_ALLOWED', 'IDEA_NOT_ALLOWED'], ['BEDROCK_NEEDS_SUPPORT', 'IDEA_NEEDS_SUPPORT'], ['BEDROCK_NO_CHANGE', 'IDEA_NEEDS_DETAIL']])('%s is a refusal here as well', async (marker, code) => {
    for (const answer of [marker, tags(marker), tags(HEADING, marker)]) {
      const r = await run({ section: HEADING }, answer);
      expect([r.statusCode, r.body.code]).toEqual([422, code]);
    }
  });
});

describe('the whole document, as before', () => {
  it.each([['missing', undefined], ['empty', ''], ['unknown', '## 99. Nothing'], ['one word', 'Matrix']])('section %s', async (_name, section) => {
    const r = await run({ section }, tags(`${DOC}\n\n## 8. New\nA new part.`));
    expect(r.body.updatedMarkdown).toContain('## 8. New');
    expect(r.body.changedSections).toEqual(['8. New']);
    expect(h.ai.mock.calls[0][1]).not.toContain('ONE SECTION');
  });
  it('a heading that exists twice', async () => {
    const twice = '# T\n\n## A\none\n\n## A\ntwo';
    const r = await run({ currentPrompt: twice, section: '## A' }, tags('# T\n\n## A\none\n\n## A\nthree'));
    expect(r.body.updatedMarkdown).toContain('three');
  });
  it('a wrong or very long section field is a 400', async () => {
    for (const section of [7, {}, ['a'], 'x'.repeat(501)]) expect((await run({ section }, tags(NEW))).statusCode).toBe(400);
    expect(h.ai).not.toHaveBeenCalled();
  });
});

it('changedSections names new and changed main sections, not a moved blank line', () => {
  expect(changedSections('# T\n\n## A\none\n\n## B\ntwo', '# T\n## A\none\n\n\n## B\ntwo!\n### C\nx')).toEqual(['B']);
  expect(changedSections(DOC, DOC)).toEqual([]);
  // A heading in a code block is no section
  expect(findNamedSection('# T\n```md\n## A\n```\n## B\nx', '## A')).toBeNull();
  expect(splitSections(DOC).length).toBeGreaterThan(5);
});
