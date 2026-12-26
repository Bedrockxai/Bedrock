// The REAL server code (usage records, ratings, dashboard, daily cleanup, account deletion) on an in-memory Postgres as the
// limited app role: before migration 0022, after it with `roles` forgotten, and after both. It must behave the same in
// all three, so the order of publishing the backend and applying 0022 is free. Only sign-in, rate limiter and the AI
// providers' answers are faked.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadPglite, migrateUp, readDbFile, rows, runSql, seedUsers } from './helper';

const { state } = vi.hoisted(() => {
  process.env.DATABASE_URL = 'postgresql://nobody@db.invalid/none'; // never contacted: the driver below is replaced
  return { state: { db: null as any } };
});
vi.mock('@neondatabase/serverless', () => ({
  neon: () => (strings: TemplateStringsArray, ...values: unknown[]) =>
    state.db.query(strings.reduce((q, s, i) => q + s + (i < values.length ? `$${i + 1}` : ''), ''), values).then((r: any) => r.rows),
}));
vi.mock('../../api/_lib/auth.js', () => ({
  authenticateRequest: async () => ({ id: 'ua', email: 'a@x.test', name: 'A', role: 'r', plan: 'Free', subscriptionTier: 'free', isGuest: false }),
}));
vi.mock('../../api/_lib/rateLimiter.js', () => ({ enforceRateLimit: async () => true, getClientIp: () => '203.0.113.7', getRedisClient: () => null }));

import traces, { handlePurgeLogs } from '../../api/traces/index';
import prompts from '../../api/prompts/index';
import { executeAiCompletion } from '../../api/_lib/ai';
import { AI_PROVIDERS } from '../../api/_lib/loadBalancer';
import { recordExecutionTrace } from '../../api/_lib/security';
import { eraseAccountData } from '../../api/_lib/accountDeletion';

const PGlite = await loadPglite();
const SECRET = 'only-for-this-test';
const LABELS = { type: 'writing', depth: 'short', promptVersion: '2026-12-a', quality: 'passed' } as const;

describe.skipIf(!PGlite)('the server before and after 0022', () => {
  let db: any;
  const errors = vi.fn();
  async function call(handler: any, method: string, body: object = {}, headers: object = {}, query: object = {}) {
    const res: any = { statusCode: 200 };
    res.status = (code: number) => ((res.statusCode = code), res);
    res.json = (value: unknown) => ((res.body = value), res);
    for (const name of ['setHeader', 'on', 'end']) res[name] = () => res;
    await handler({ method, headers, query, body }, res);
    return res;
  }
  const rate = async (generationId: string) => (await call(prompts, 'POST', { generationId, rating: 'up' }, {}, { action: 'rate' })).statusCode;
  const cleanup = () => call(handlePurgeLogs, 'GET', {}, { authorization: `Bearer ${SECRET}` });

  beforeEach(() => {
    vi.stubEnv('CRON_SECRET', SECRET);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(errors);
    errors.mockClear();
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    await db?.close();
  });

  const stages = [['0021', '0021', false], ['0022, roles not run again', '0022', false], ['0022 and roles', '0022', true]] as const;
  for (const [name, upTo, rolesAgain] of stages) {
    it(name, async () => {
      db = state.db = new PGlite();
      const applied = new Set<string>();
      await migrateUp(db, applied, '0021');
      await db.query('CREATE ROLE bedrock_app NOLOGIN');
      await runSql(db, readDbFile('roles.sql'));
      await seedUsers(db);
      await migrateUp(db, applied, upTo);
      if (rolesAgain) await runSql(db, readDbFile('roles.sql'));
      await db.query(`INSERT INTO "Trace"(id,user_id,node_origin,model_target,tokens_used,latency_ms,status,created_at)
        VALUES ('old','ua','n','m',1,1,'success',(now() AT TIME ZONE 'UTC') - interval '91 days')`);
      await db.query('SET ROLE bedrock_app');

      await recordExecutionTrace({ userId: 'ua', nodeOrigin: 'Wizard.synthesize', modelTarget: 'm', tokensUsed: 5, latencyMs: 7, status: 'success' });
      expect((await call(traces, 'POST', { node: 'n', model: 'm', status: 'OK' })).statusCode).toBe(200);
      // A document of the new server: its usage record is never lost; it can be rated once 0022 and roles are there
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      await recordExecutionTrace({ userId: 'ua', nodeOrigin: 'Wizard.synthesize', modelTarget: 'Groq GPT-OSS 120B (openai/gpt-oss-120b)', tokensUsed: 5, latencyMs: 7, status: 'success', id: 'TRC-doc', document: LABELS });
      expect(await rate('TRC-doc')).toBe(rolesAgain ? 200 : 503);
      const list = await call(traces, 'GET');
      expect(list.statusCode).toBe(200);
      expect(list.body.traces).toHaveLength(4);
      expect(Object.keys(list.body.traces[0]).sort()).toEqual(['fullDate', 'id', 'latency', 'model', 'node', 'status', 'time', 'tokens']);

      const cron = await cleanup();
      expect([cron.statusCode, cron.body.finished, cron.body.deleted.traces]).toEqual([200, true, 1]);
      expect(await eraseAccountData('ua')).toEqual({ deletedUser: true, prompts: 0, workflows: 0, traces: 3 });
      expect(errors).not.toHaveBeenCalled();
    });
  }

  /** The model name the real AI code gives back when only this provider answers. */
  async function nameFrom(target: (typeof AI_PROVIDERS)[number]) {
    for (const [key, provider] of [['GROQ_API_KEY', 'groq'], ['GEMINI_API_KEY', 'gemini'], ['OPENROUTER_API_KEY', 'openrouter']]) {
      vi.stubEnv(key, provider === target.provider ? 'fake-key-for-this-test' : '');
    }
    vi.stubGlobal('fetch', async (url: unknown, init?: { body?: string }) => {
      const asked = `${String(url)} ${init?.body ?? ''}`;
      const mine = asked.includes(`${target.model}:`) || asked.includes(`"model":"${target.model}"`);
      if (!mine) return new Response('{}', { status: 500 });
      const text = 'An answer.';
      return Response.json(target.provider === 'gemini'
        ? { candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] }
        : { choices: [{ message: { content: text }, finish_reason: 'stop' }] });
    });
    try {
      return (await executeAiCompletion('p', 's')).model;
    } finally {
      vi.unstubAllGlobals();
    }
  }

  it('a rated document keeps the name of the model that wrote it, for every model of the server', async () => {
    db = state.db = new PGlite();
    await migrateUp(db, new Set<string>());
    await db.query('CREATE ROLE bedrock_app NOLOGIN');
    await runSql(db, readDbFile('roles.sql'));
    await seedUsers(db);
    await db.query('SET ROLE bedrock_app');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const names: string[] = [];
    for (const target of AI_PROVIDERS) {
      const model = await nameFrom(target);
      expect(model).toBe(`${target.name} (${target.model})`);
      names.push(model);
      await recordExecutionTrace({ userId: 'ua', nodeOrigin: 'Wizard.synthesize', modelTarget: model, tokensUsed: 5, latencyMs: 7, status: 'success', id: `TRC-${target.id}`, document: LABELS });
      expect(await rate(`TRC-${target.id}`)).toBe(200);
    }
    expect((await rows(db, 'SELECT model_target FROM "PromptRating"')).map((r: any) => r.model_target).sort()).toEqual(names.sort());
  });

  it('the daily job goes on until every old rating is gone, also when nothing else is old', async () => {
    db = state.db = new PGlite();
    await migrateUp(db, new Set<string>());
    await db.query('CREATE ROLE bedrock_app NOLOGIN');
    await runSql(db, readDbFile('roles.sql'));
    await seedUsers(db);
    await db.query('ALTER TABLE "Trace" DISABLE TRIGGER USER'); // daily cap (0015)
    await db.query(`INSERT INTO "Trace" SELECT 't'||g, 'ua', 'n', 'm', 1, 1, 'success', now() AT TIME ZONE 'UTC', 'writing' FROM generate_series(1, 6000) g`);
    await db.query(`INSERT INTO "PromptRating"(id,user_id,trace_id,rating,created_at)
      SELECT 'r'||g, 'ua', 't'||g, 'up', now() - interval '181 days' FROM generate_series(1, 6000) g`);
    await db.query('SET ROLE bedrock_app');
    const cron = await cleanup();
    expect(cron.body).toMatchObject({ finished: true, rounds: 3, deleted: { traces: 6000 } }); // 5,000 + 1,000 + 0
    expect(await rows(db, 'SELECT count(*)::int AS n FROM "PromptRating"')).toEqual([{ n: 0 }]);
    expect(await rows(db, 'SELECT count(*)::int AS n FROM "Trace"')).toEqual([{ n: 6000 }]);
  });
});
