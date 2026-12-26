import { beforeEach, describe, expect, it, vi } from 'vitest';

// `understanding` in POST /api/ai/generate-questions, with faked AI answers.
const h = vi.hoisted(() => ({ ai: vi.fn(), reserveQuota: vi.fn() }));
vi.mock('../../_lib/auth.js', () => ({ authenticateRequest: async () => null }));
vi.mock('../../_lib/rateLimiter.js', () => ({ enforceRateLimit: async () => true, getClientIp: () => '203.0.113.7', getRedisClient: () => null }));
vi.mock('../../_lib/db.js', () => ({ getDb: () => async () => [], logSecurityEvent: async () => undefined }));
vi.mock('../../_lib/security.js', async (original) => ({
  ...(await original<object>()), reserveQuota: h.reserveQuota, releaseQuota: async () => undefined, recordExecutionTrace: async () => undefined, checkPromptInjection: () => false,
}));
vi.mock('../../_lib/ai.js', async (original) => ({ ...(await original<object>()), executeAiCompletion: h.ai }));

import generateQuestions from '../generate-questions.js';
import { UNDERSTANDING_RULE } from '../../_lib/questionPrompts.js';

const questions = [1, 2, 3].map((n) => ({ id: `q${n}`, questionText: `Who uses part ${n}?`, questionType: 'free_text' }));
async function ask(understanding: unknown, more: object = {}, raw?: string | Error) {
  h.ai.mockReset().mockImplementation(async () => {
    if (raw instanceof Error) throw raw;
    return { text: raw ?? JSON.stringify({ intent: 'request', clarity: 'partial', questions, understanding }), model: 'm' };
  });
  const r: any = { statusCode: 200, setHeader: () => r, on: () => r };
  r.status = (code: number) => ((r.statusCode = code), r);
  r.json = (value: unknown) => ((r.body = value), r);
  await (generateQuestions as any)({ method: 'POST', body: { ideaText: 'a booking site for my salon', targetType: 'coding-agent', responseVersion: 2, ...more }, query: {}, headers: {} }, r);
  return r;
}

let logs: string[] = [];
beforeEach(() => {
  h.reserveQuota.mockReset().mockResolvedValue({ allowed: true, unavailable: false, bucket: 'assist', limit: 100, resetMs: 1, reservationId: 'r' });
  logs = [];
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(' ')));
});

describe('understanding', () => {
  it('is passed on, and not logged', async () => {
    const understanding = { goal: 'सैलून के लिए बुकिंग साइट', audience: null, result: 'A prompt for a coding agent' };
    const r = await ask(understanding);
    expect(r.body).toMatchObject({ status: 'questions', clarity: 'partial', understanding });
    expect(r.body.questions).toHaveLength(3);
    expect(h.ai.mock.calls[0][1]).toContain(UNDERSTANDING_RULE);
    expect(logs.join('\n')).not.toMatch(/सैलून|coding agent/);
  });

  it('words for "nothing", other types and markers become null; long and broken lines are made short', async () => {
    const r = await ask({ goal: `Line one\n\n## two ${'x'.repeat(400)}`, audience: 'Not specified.', result: ['a'], extra: 'no' });
    expect(Object.keys(r.body.understanding)).toEqual(['goal', 'audience', 'result']);
    expect(r.body.understanding).toMatchObject({ audience: null, result: null });
    expect(r.body.understanding.goal).toMatch(/^Line one ## two x+…$/);
    expect(r.body.understanding.goal.length).toBeLessThanOrEqual(200);
    expect((await ask({ goal: 'BEDROCK_NOT_ALLOWED', audience: 'Salons', result: null })).body.understanding).toEqual({ goal: null, audience: 'Salons', result: null });
  });

  it('an unusable one never costs the user the questions', async () => {
    for (const bad of [undefined, null, 'text', 7, [], {}, { goal: '', audience: 'null', result: 'N/A' }, { goal: { a: 1 } }]) {
      const r = await ask(bad);
      expect(r.statusCode).toBe(200);
      expect(r.body.questions).toHaveLength(3);
      expect(r.body).not.toHaveProperty('understanding');
    }
  });

  it('old clients: not asked for and not sent', async () => {
    const r = await ask({ goal: 'A site', audience: null, result: null }, { responseVersion: undefined });
    expect(Array.isArray(r.body)).toBe(true);
    expect(h.ai.mock.calls[0][1]).not.toContain(UNDERSTANDING_RULE);
  });

  it('not with a refusal, and not when Bedrock uses its own questions', async () => {
    const goal = { goal: 'zebra', audience: null, result: null };
    const refused = await ask(null, {}, JSON.stringify({ intent: 'not_allowed', questions: [], understanding: goal }));
    expect([refused.body.status, JSON.stringify(refused.body).includes('zebra')]).toEqual(['needs_detail', false]);
    const own = await ask(null, {}, JSON.stringify({ intent: 'request', clarity: 'vague', questions: [], understanding: goal }));
    expect(JSON.stringify(own.body)).not.toContain('zebra');
  });
});
