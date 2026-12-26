// What the idea check leaves in the database: the real routes (generate-questions, synthesize, refine, traces), the real quota,
// trace and security-log SQL on an in-memory Postgres, as the limited app role. Only the AI, sign-in and rate limiter are faked.
// Rules: agent-sync/SMART-CHECK-0-RULES.md, section 7.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { errorOf, loadPglite, migrateUp, neonLike, readDbFile, rows, runSql, seedUsers } from './helper';
// @ts-ignore plain .mjs without types
import { collectQuestionReport } from '../../db/lib/questionReport.mjs';

const { ai, state } = vi.hoisted(() => {
  process.env.DATABASE_URL = 'postgresql://nobody@db.invalid/none'; // never contacted: the driver below is replaced
  return { ai: vi.fn(), state: { db: null as any, user: 'ua' as string | null } };
});
vi.mock('@neondatabase/serverless', () => ({
  neon: () => (strings: TemplateStringsArray, ...values: unknown[]) =>
    state.db.query(strings.reduce((q, s, i) => q + s + (i < values.length ? `$${i + 1}` : ''), ''), values).then((r: any) => r.rows),
}));
vi.mock('../../api/_lib/auth.js', () => ({
  authenticateRequest: async () => (state.user ? { id: state.user, email: 'a@x.test', name: 'A', role: 'r', plan: 'Free', subscriptionTier: 'free', isGuest: false } : null),
}));
vi.mock('../../api/_lib/rateLimiter.js', () => ({ enforceRateLimit: async () => true, getClientIp: () => '203.0.113.7', getRedisClient: () => null }));
vi.mock('../../api/_lib/ai.js', async (original) => ({ ...(await original<object>()), executeAiCompletion: ai }));

import generateQuestions from '../../api/ai/generate-questions';
import refine from '../../api/ai/refine';
import synthesize from '../../api/ai/synthesize';
import { goodDocument } from '../../api/_lib/__tests__/goodDocument';
import traces from '../../api/traces/index';

const PGlite = await loadPglite();
const IDEA = 'my zebra sentence nobody may store';
const MODEL = 'Google Gemini Flash (latest) (gemini-flash-latest)';
const MARKER = { needs_support: 'BEDROCK_NEEDS_SUPPORT', not_allowed: 'BEDROCK_NOT_ALLOWED', not_a_request: 'BEDROCK_NO_CHANGE' } as const;
type Marker = keyof typeof MARKER;

describe.skipIf(!PGlite)('what a refused request leaves in the database', () => {
  let db: any;
  async function call(handler: unknown, body: object) {
    const res: any = { statusCode: 200, headersSent: false };
    res.status = (code: number) => ((res.statusCode = code), res);
    res.json = (value: unknown) => ((res.body = value), res);
    res.writeHead = (code: number) => ((res.statusCode = code), (res.headersSent = true), res);
    for (const name of ['setHeader', 'on', 'once', 'off', 'write', 'end']) res[name] = () => res;
    await (handler as (req: unknown, res: unknown) => Promise<unknown>)({ method: 'POST', headers: {}, query: {}, body }, res);
    await new Promise((done) => setTimeout(done, 50)); // rows are written after the answer
    return res;
  }
  const ask = (intent: string, force = false) => {
    ai.mockResolvedValue({ text: JSON.stringify({ intent, clarity: 'vague', questions: [] }), model: 'm' });
    return call(generateQuestions, { ideaText: IDEA, targetType: 'coding-agent', responseVersion: 2, force });
  };
  /** The AI gives this answer instead of a document, in one piece or word by word. */
  const answers = (text: string) => ai.mockImplementation(async (_p: string, _s: string, _u: unknown, onToken?: (t: string) => void) => {
    onToken?.(text);
    return { text, model: MODEL };
  });
  const synth = (text: string, stream = false) => {
    answers(text);
    return call(synthesize, { ideaText: IDEA, targetType: 'writing', answers: [{ questionId: 'q1', value: 'zebra answer' }], questions: [], stream });
  };
  const change = (text: string) => {
    answers(text);
    return call(refine, { currentPrompt: goodDocument('writing', 'zebra'), instruction: IDEA });
  };
  const stored = async () => (await rows(db, `SELECT status FROM "Trace" ORDER BY created_at, id`)).map((r: any) => r.status);
  /** Every row of every table, as text. */
  const everything = async () => {
    const tables = await rows(db, `SELECT table_name t FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`);
    let all = '';
    for (const { t } of tables) all += JSON.stringify(await rows(db, `SELECT to_jsonb(x) j FROM "${t}" x`));
    return all;
  };

  beforeAll(async () => {
    db = state.db = new PGlite();
    await migrateUp(db, new Set<string>());
    await db.query('CREATE ROLE bedrock_app NOLOGIN');
    await runSql(db, readDbFile('roles.sql'));
    await seedUsers(db);
  });
  beforeEach(async () => {
    state.user = 'ua';
    await db.query('RESET ROLE');
    for (const t of ['Trace', 'SecurityLog', 'QuotaEvent']) await db.query(`DELETE FROM "${t}"`);
    await db.query('SET ROLE bedrock_app');
    for (const method of ['log', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  });
  afterAll(() => db?.close());

  it('no stored row holds the text or the word needs_support, with or without "Continue anyway" or an account', async () => {
    for (const user of ['ua', null]) {
      state.user = user;
      for (const intent of ['needs_support', 'not_allowed', 'off_topic', 'not_a_request']) {
        for (const force of [false, true]) await ask(intent, force);
      }
      for (const marker of Object.keys(MARKER) as Marker[]) {
        await db.query('DELETE FROM "QuotaEvent"'); // the free limit is not what is tested here
        for (const refused of [await synth(MARKER[marker]), await synth(MARKER[marker], true), await change(MARKER[marker])]) {
          expect(refused.body, marker).toMatchObject({ reason: marker }); // it did reach the AI and was refused
        }
      }
    }
    await db.query('RESET ROLE');
    // the routes did write: 8 question requests and 9 refusals of the signed-in user
    expect((await rows(db, `SELECT count(*)::int n FROM "Trace"`))[0].n).toBe(17);
    expect(await everything()).not.toMatch(/needs[\s_-]*support|zebra|BEDROCK_/i);
  });

  it('each decision arrives under its name, and needs_support as not_a_request', async () => {
    for (const intent of ['off_topic', 'not_allowed', 'needs_support', 'not_a_request']) await ask(intent);
    expect((await stored()).sort()).toEqual(['not_a_request', 'not_a_request', 'not_allowed', 'off_topic']);
    expect(await rows(db, `SELECT event_type FROM "SecurityLog"`)).toEqual([{ event_type: 'CONTENT_NOT_ALLOWED' }]);
  });

  it.each([
    ['question step, "Continue anyway"', (marker: Marker) => ask(marker, true)],
    ['synthesize', (marker: Marker) => synth(MARKER[marker])],
    ['synthesize as a stream', (marker: Marker) => synth(MARKER[marker], true)],
    ['refine', (marker: Marker) => change(MARKER[marker])],
  ])('%s: needs_support is stored as an answered request, because only that is ordinary there', async (name, send) => {
    for (const [marker, status] of [['needs_support', 'success'], ['not_allowed', 'not_allowed'], ['not_a_request', 'not_a_request']] as const) {
      if (marker === 'not_a_request' && name.startsWith('question')) continue; // "Continue anyway" overrules exactly this one
      await db.query('DELETE FROM "Trace"');
      await send(marker);
      expect(await stored(), marker).toEqual([status]);
    }
    expect(await rows(db, `SELECT event_type FROM "SecurityLog"`)).toEqual([{ event_type: 'CONTENT_NOT_ALLOWED' }]);
  });

  it('the usage record of someone in danger looks like the one of a finished document or change', async () => {
    const shape = async (send: () => Promise<unknown>) => {
      await db.query('DELETE FROM "Trace"');
      await send();
      return rows(db, `SELECT node_origin, model_target, status, target_type, depth, prompt_version, quality_status, left(id, 4) AS id FROM "Trace"`);
    };
    const document = await shape(() => synth(goodDocument('writing')));
    expect(document).toMatchObject([{ status: 'success', target_type: 'writing', quality_status: 'passed', model_target: MODEL, id: 'TRC-' }]);
    expect(await shape(() => synth(MARKER.needs_support))).toEqual(document);
    const changed = await shape(() => change(`<updated_prompt>\n${goodDocument('writing')}\n</updated_prompt>`));
    expect(changed).toMatchObject([{ status: 'success', target_type: null }]);
    expect(await shape(() => change(MARKER.needs_support))).toEqual(changed);
  });

  it('CONTENT_NOT_ALLOWED: the account or the IP address, never both, and a fixed message, from all three routes', async () => {
    for (const user of ['ua', null]) {
      state.user = user;
      await db.query('DELETE FROM "SecurityLog"');
      await ask('not_allowed');
      await synth(MARKER.not_allowed);
      await change(MARKER.not_allowed);
      const message = 'A request was refused because its content is not allowed';
      expect(await rows(db, `SELECT user_id, ip_address, endpoint, message FROM "SecurityLog" ORDER BY endpoint`)).toEqual(
        ['ai/generate-questions', 'ai/refine', 'ai/synthesize'].map((endpoint) => ({ user_id: user, ip_address: user ? null : '203.0.113.7', endpoint, message })));
    }
  });

  it('a signed-in user cannot fake a refusal through POST /api/traces, nor change the shares of the report', async () => {
    for (const node of ['Wizard.generateQuestions', 'Wizard.generateQuestions.forced']) {
      for (const status of ['not_allowed', 'off_topic', 'not_a_request', 'success']) {
        expect((await call(traces, { node, model: 'm', status })).statusCode).toBe(200);
      }
    }
    expect(new Set(await stored())).toEqual(new Set(['OK']));
    expect((await collectQuestionReport(neonLike(db))).windows[0]).toMatchObject({ total: 0, notAllowed: 0, forced: 0 });
  });

  it('CONTENT_NOT_ALLOWED fits in the security log with an account, and without one but with an IP address', async () => {
    const insert = `INSERT INTO "SecurityLog" (id, user_id, event_type, severity, ip_address, endpoint, message, created_at)
      VALUES ($1, $2, 'CONTENT_NOT_ALLOWED', 'WARN', $3, 'ai/generate-questions', 'Request refused', NOW())`;
    expect(await errorOf(db, insert, ['n1', 'ua', null])).toBeNull();
    expect(await errorOf(db, insert, ['n2', null, '2001:0db8:85a3:0000:0000:8a2e:0370:7334'])).toBeNull();
    expect((await collectQuestionReport(neonLike(db))).events[0]).toEqual({ days: 7, events: 2, accounts: 1, withoutAccount: 1 });
  });

  it('CONTENT_NOT_ALLOWED rows go after 90 days; deleting the account removes the link to it, not the row', async () => {
    await db.query('RESET ROLE');
    await db.query(`INSERT INTO "User"(id,email,password_hash,name,updated_at) VALUES ('gone','g@x.test','x','g',now())`);
    await db.query(`INSERT INTO "SecurityLog"(id,user_id,event_type,message,created_at) VALUES
      ('d91','gone','CONTENT_NOT_ALLOWED','Request refused',(now() AT TIME ZONE 'UTC') - interval '91 days'),
      ('d89','gone','CONTENT_NOT_ALLOWED','Request refused',(now() AT TIME ZONE 'UTC') - interval '89 days'),
      ('d0','gone','CONTENT_NOT_ALLOWED','Request refused',now() AT TIME ZONE 'UTC')`);
    await db.query('SET ROLE bedrock_app');
    await db.query('SELECT * FROM purge_old_logs()');
    const left = () => rows(db, `SELECT id, user_id FROM "SecurityLog" ORDER BY id`);
    expect(await left()).toEqual([{ id: 'd0', user_id: 'gone' }, { id: 'd89', user_id: 'gone' }]);
    await db.query(`SELECT * FROM delete_user_data('gone')`);
    expect(await left()).toEqual([{ id: 'd0', user_id: null }, { id: 'd89', user_id: null }]);
    expect((await collectQuestionReport(neonLike(db))).events[0]).toEqual({ days: 7, events: 1, accounts: 0, withoutAccount: 1 });
  });
});
