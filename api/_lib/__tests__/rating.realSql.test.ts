import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadPglite, migrateUp, migrationNumbers, readDbFile, rows, runSql, seedUsers } from '../../../tests/db/helper.js';

// POST /api/prompts?action=rate and the usage record with its labels, on a real Postgres engine (PGlite) as the limited
// app role: before migration 0022, after it with `roles` forgotten, and after both. Without 0022 in db/migrations
// (Database adds it) the last two are skipped.
const h = vi.hoisted(() => ({ db: null as any, user: null as any, limits: [] as unknown[][], allowed: true }));
vi.mock('@neondatabase/serverless', () => ({
  neon: () => async (strings: TemplateStringsArray, ...values: unknown[]) =>
    (await h.db.query(strings.reduce((t, s, i) => t + (i ? `$${i}` : '') + s, ''), values)).rows,
}));
vi.mock('../auth.js', () => ({ authenticateRequest: async () => h.user }));
vi.mock('../rateLimiter.js', () => ({
  enforceRateLimit: async (_req: unknown, res: any, preset: string, key?: string) => {
    h.limits.push([preset, key]);
    if (preset !== 'rating' || h.allowed) return true;
    res.status(429).json({});
    return false;
  },
  getClientIp: () => '203.0.113.7',
  getRedisClient: () => null,
}));

import prompts from '../../prompts/index.js';
import { recordExecutionTrace } from '../security.js';

const PGlite = await loadPglite();
const HAS_0022 = migrationNumbers().includes('0022');
const LABELS = { type: 'writing', depth: 'short', promptVersion: '2026-12-a', quality: 'improved' } as const;
const usage = { userId: 'ua', nodeOrigin: 'Wizard.synthesize', modelTarget: 'gemini-2.5-flash', tokensUsed: 5, latencyMs: 7, status: 'success' } as const;
const ID = 'TRC-11111111-1111-4111-8111-111111111111';

async function rate(body: unknown, method = 'POST') {
  const r: any = { statusCode: 200, setHeader: () => r };
  r.status = (code: number) => ((r.statusCode = code), r);
  r.json = (value: unknown) => ((r.body = value), r);
  await prompts({ method, body, query: { action: 'rate' }, headers: {} } as any, r);
  return [r.statusCode, r.body?.code ?? (r.body?.ok === true ? 'ok' : undefined)];
}

let logs: string[] = [];
beforeEach(() => {
  vi.stubEnv('DATABASE_URL', 'postgres://pglite-in-memory');
  h.user = { id: 'ua' };
  h.limits = [];
  h.allowed = true;
  logs = [];
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(' ')));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('without a database', () => {
  beforeEach(() => {
    h.db = { query: vi.fn(async () => ({ rows: [{ rating: 'up' }] })) };
  });

  it('refuses everything that is not a rating, before any SQL', async () => {
    const down = { generationId: ID, rating: 'down' };
    for (const body of [
      undefined, null, 'x', [], {}, { rating: 'up' }, { generationId: ID }, { generationId: 7, rating: 'up' }, { generationId: 'abc', rating: 'up' }, { generationId: `${ID}' OR 1=1`, rating: 'up' },
      { generationId: `TRC-${'a'.repeat(91)}`, rating: 'up' }, { generationId: ID, rating: 'UP' }, { ...down, reasons: 'too_long' }, { ...down, reasons: null }, { ...down, reasons: ['my own words'] }, { ...down, reasons: [['too_long']] },
      { ...down, reasons: ['too_long', 'too_long'] }, { ...down, reasons: ['too_long', 'too_generic', 'wrong_facts', 'too_short'] }, { generationId: ID, rating: 'up', reasons: ['too_long'] },
    ]) expect(await rate(body), JSON.stringify(body)).toEqual([400, 'INVALID_RATING']);
    expect(h.db.query).not.toHaveBeenCalled();
  });

  it('needs an account, POST, and has its own limit per account', async () => {
    expect(await rate({ generationId: ID, rating: 'up' }, 'GET')).toEqual([405, undefined]);
    h.allowed = false;
    expect((await rate({ generationId: ID, rating: 'up' }))[0]).toBe(429);
    expect(h.limits).toContainEqual(['rating', 'ua']);
    h.user = null;
    expect((await rate({ generationId: ID, rating: 'up' }))[0]).toBe(401);
    expect(h.db.query).not.toHaveBeenCalled();
  });

  it.each([
    ['42P01', '', 503, 'FEATURE_NOT_READY'], ['42703', '', 503, 'FEATURE_NOT_READY'], ['42501', '', 503, 'FEATURE_NOT_READY'],
    ['23503', 'RATING_TRACE_NOT_FOUND', 404, 'GENERATION_NOT_FOUND'],
  ])('database error %s', async (code, message, status, expected) => {
    h.db.query.mockRejectedValue(Object.assign(new Error(message), { code }));
    expect(await rate({ generationId: ID, rating: 'up' })).toEqual([status, expected]);
  });
  it('any other database error is an ordinary failure', async () => {
    h.db.query.mockRejectedValue(new Error('socket closed'));
    const [status, code] = await rate({ generationId: ID, rating: 'up' });
    expect(status).toBeGreaterThanOrEqual(500);
    expect(code).not.toBe('FEATURE_NOT_READY');
  });

  it.each([
    ['42703', 'column does not exist', 2], ['23514', 'violates check constraint "Trace_quality_chk"', 2],
    ['23514', 'DAILY_TRACE_LIMIT: too many', 1], ['08006', 'connection failure', 1],
  ])('usage record: %s %s = %i attempts', async (code, message, attempts) => {
    h.db.query.mockRejectedValueOnce(Object.assign(new Error(message), { code }));
    await recordExecutionTrace({ ...usage, id: ID, document: LABELS });
    expect(h.db.query).toHaveBeenCalledTimes(attempts);
    for (const [, values] of h.db.query.mock.calls) expect(values[0]).toBe(ID);
  });
});

describe.skipIf(!PGlite)('on a real database', () => {
  afterEach(async () => {
    await h.db?.close();
  });
  async function open(upTo: string, rolesAgain = false) {
    h.db = new PGlite();
    const applied = new Set<string>();
    await migrateUp(h.db, applied, '0021');
    await h.db.query('CREATE ROLE bedrock_app NOLOGIN');
    await runSql(h.db, readDbFile('roles.sql'));
    await seedUsers(h.db);
    await migrateUp(h.db, applied, upTo);
    if (rolesAgain) await runSql(h.db, readDbFile('roles.sql'));
    await h.db.query('SET ROLE bedrock_app');
  }

  it('before 0022: the usage record is stored without labels, ratings are "not ready"', async () => {
    await open('0021');
    await recordExecutionTrace({ ...usage, id: ID, document: LABELS });
    expect(await rows(h.db, 'SELECT id, status, tokens_used FROM "Trace"')).toEqual([{ id: ID, status: 'success', tokens_used: 5 }]);
    expect(await rate({ generationId: ID, rating: 'up' })).toEqual([503, 'FEATURE_NOT_READY']);
  });

  it.skipIf(!HAS_0022)('0022, roles not run again: labels are stored, ratings are "not ready"', async () => {
    await open('0022');
    await recordExecutionTrace({ ...usage, id: ID, document: LABELS });
    expect(await rows(h.db, 'SELECT target_type FROM "Trace"')).toEqual([{ target_type: 'writing' }]);
    expect(await rate({ generationId: ID, rating: 'up' })).toEqual([503, 'FEATURE_NOT_READY']);
  });

  it.skipIf(!HAS_0022)('0022 and roles: one rating per document, only for your own generated one', async () => {
    await open('0022', true);
    await recordExecutionTrace({ ...usage, id: ID, document: LABELS });
    await recordExecutionTrace({ ...usage, id: 'TRC-foreign', userId: 'ub', document: LABELS });
    await recordExecutionTrace({ ...usage, id: 'TRC-other-call' });
    await recordExecutionTrace({ ...usage, id: 'TRC-new-type', document: { ...LABELS, type: 'unknown_type' as any } });
    expect(await rows(h.db, 'SELECT id, target_type, depth, prompt_version, quality_status FROM "Trace" ORDER BY id')).toEqual([
      { id: ID, target_type: 'writing', depth: 'short', prompt_version: '2026-12-a', quality_status: 'improved' },
      { id: 'TRC-foreign', target_type: 'writing', depth: 'short', prompt_version: '2026-12-a', quality_status: 'improved' },
      ...['TRC-new-type', 'TRC-other-call'].map((id) => ({ id, target_type: null, depth: null, prompt_version: null, quality_status: null })),
    ]);

    const RATINGS = 'SELECT user_id, trace_id, rating, reasons, target_type, depth, model_target, prompt_version FROM "PromptRating"';
    const copied = { user_id: 'ua', trace_id: ID, target_type: 'writing', depth: 'short', model_target: 'gemini-2.5-flash', prompt_version: '2026-12-a' };
    // Extra fields of the client change nothing
    expect(await rate({ generationId: ID, rating: 'down', reasons: ['too_generic', 'wrong_facts'], model_target: 'fake', user_id: 'ub' })).toEqual([200, 'ok']);
    expect(await rows(h.db, RATINGS)).toEqual([{ ...copied, rating: 'down', reasons: ['too_generic', 'wrong_facts'] }]);
    expect(await rate({ generationId: ID, rating: 'up' })).toEqual([200, 'ok']);
    expect(await rows(h.db, RATINGS)).toEqual([{ ...copied, rating: 'up', reasons: [] }]);

    // Somebody else's document, an unknown one and a call that made no document: all the same answer
    for (const generationId of ['TRC-foreign', 'TRC-unknown', 'TRC-other-call']) expect(await rate({ generationId, rating: 'up' })).toEqual([404, 'GENERATION_NOT_FOUND']);
    expect(await rows(h.db, 'SELECT count(*)::int AS n FROM "PromptRating"')).toEqual([{ n: 1 }]);
  });
});
