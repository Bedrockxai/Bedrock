// In-memory Postgres (PGlite) tests for migration 0022 (ratings and quality labels), as the limited app role, with the
// exact queries Backend copies from db/PAGING.md. No Neon connection, no real user data.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { errorOf, loadPglite, migrateDown, migrateUp, neonLike, readDbFile, readMigration, rows, runSql, seedUsers } from './helper';
// @ts-ignore plain .mjs without types
import { collectStats } from '../../db/lib/stats.mjs';
// @ts-ignore plain .mjs without types
import { anonymize, markDev } from '../../db/lib/anonymize.mjs';
import { AI_PROVIDERS } from '../../api/_lib/loadBalancer';

const PGlite = await loadPglite();
const PAGING = readDbFile('PAGING.md').replace(/\r\n/g, '\n');
const query = (name: string) => new RegExp(`\`\`\`sql\\n-- name: ${name}\\n([\\s\\S]*?)\`\`\``).exec(PAGING)![1].trim();
const SAVE = query('rating_save');
const TRACE = query('trace_insert_labelled');
const OLD_TRACE = `INSERT INTO "Trace" (id, user_id, node_origin, model_target, tokens_used, latency_ms, status, created_at)
  VALUES ($1, $2, 'Wizard.synthesize', 'openai/gpt-oss-120b', 10, 20, 'success', NOW())`;
const SENTENCE = 'My name is Ada and my idea is an app for my sick mother';
const REASONS = ['ignored_my_answer', 'too_generic', 'too_long', 'too_short', 'wrong_facts', 'not_what_i_meant'];

const doc = (db: any, id: string, user: string, over: any[] = []) => {
  const v = [id, user, 'Wizard.synthesize', 'openai/gpt-oss-120b', 10, 20, 'success', 'writing', 'short', '2026-12-a', 'passed'];
  over.forEach((x, i) => { if (x !== undefined) v[i] = x; });
  return db.query(TRACE, v);
};
const functions = (db: any) => rows(db, `SELECT proname, replace(pg_get_functiondef(oid), E'\\r', '') AS def, proacl::text AS acl FROM pg_proc
  WHERE pronamespace = 'public'::regnamespace ORDER BY proname`);
const age = (db: any, id: string, interval: string) => db.query(`INSERT INTO "PromptRating"(id,user_id,trace_id,rating,created_at)
  SELECT 'r_' || id, user_id, id, 'up', now() - interval '${interval}' FROM "Trace" WHERE id = '${id}'`);

describe.skipIf(!PGlite)('0022 as the app role', () => {
  let db: any;
  let n = 0;
  const asApp = async <T>(fn: () => Promise<T>): Promise<T> => {
    await db.query('SET ROLE bedrock_app');
    try { return await fn(); } finally { await db.query('RESET ROLE'); }
  };
  const save = (trace: string, user: string, rating: string, reasons: string[] = []) => asApp(() => rows(db, SAVE, [`RAT-${++n}`, trace, user, rating, reasons]));
  const direct = (cols: string, vals: string) => asApp(() => errorOf(db, `INSERT INTO "PromptRating"(${cols}) VALUES (${vals})`));

  beforeAll(async () => {
    db = new PGlite();
    await migrateUp(db, new Set<string>());
    await db.query('CREATE ROLE bedrock_app NOLOGIN');
    await runSql(db, readDbFile('roles.sql'));
    await seedUsers(db);
    await asApp(async () => {
      for (const t of ['TRC-1', 'TRC-2', 'TRC-3', 'TRC-4']) await doc(db, t, 'ua');
      await doc(db, 'TRC-b', 'ub');
      await db.query(OLD_TRACE, ['TRC-old', 'ua']);
    });
  });
  afterAll(async () => { await db?.close(); });

  it('saves a rating with type, length, model and version copied from the usage record', async () => {
    expect(await save('TRC-1', 'ua', 'down', ['too_long', 'wrong_facts', 'too_generic'])).toEqual([{ rating: 'down' }]);
    const [r] = await rows(db, `SELECT * FROM "PromptRating" WHERE trace_id = 'TRC-1'`);
    expect(r).toMatchObject({ user_id: 'ua', rating: 'down', reasons: ['too_long', 'wrong_facts', 'too_generic'],
      target_type: 'writing', depth: 'short', model_target: 'openai/gpt-oss-120b', prompt_version: '2026-12-a' });
  });

  it('a second rating replaces the first: one row, old reasons gone, first date kept', async () => {
    const [before] = await rows(db, `SELECT id, created_at FROM "PromptRating" WHERE trace_id = 'TRC-1'`);
    expect(await save('TRC-1', 'ua', 'up')).toEqual([{ rating: 'up' }]);
    const after = await rows(db, `SELECT id, created_at, rating, reasons FROM "PromptRating" WHERE trace_id = 'TRC-1'`);
    expect(after).toEqual([{ ...before, rating: 'up', reasons: [] }]);
  });

  it('someone else\'s, unknown and not-generated records cannot be rated: no row, and a direct insert is refused too', async () => {
    for (const [trace, user] of [['TRC-b', 'ua'], ['TRC-1', 'ub'], ['TRC-nope', 'ua'], ['TRC-old', 'ua']]) {
      expect(await save(trace, user, 'up'), trace).toEqual([]);
      expect(await direct('id,user_id,trace_id,rating', `'x','${user}','${trace}','up'`), trace).toMatch(/RATING_TRACE_NOT_FOUND/);
    }
    expect(await rows(db, `SELECT trace_id FROM "PromptRating"`)).toEqual([{ trace_id: 'TRC-1' }]);
  });

  it('reasons: every fixed one works; wrong, repeated, too many, nested, empty-slot or with "up" are refused', async () => {
    for (const r of REASONS) expect(await save('TRC-2', 'ua', 'down', [r])).toHaveLength(1);
    const bad = (sql: string, rating = 'down') => direct('id,user_id,trace_id,rating,reasons', `'bad','ua','TRC-3','${rating}',${sql}`);
    for (const sql of [`ARRAY['${SENTENCE}']`, `ARRAY['too_long','${SENTENCE}']`, `ARRAY['too_long','too_long']`, `ARRAY['too_long','too_short','too_long']`,
      `ARRAY['too_long','too_short','wrong_facts','too_generic']`, `ARRAY['too_long',NULL]`, `ARRAY[NULL]::text[]`, `ARRAY[['too_long'],['too_short']]`,
      `'[5:6]={too_long,too_long}'::text[]`]) {
      expect(await bad(sql), sql).toMatch(/PromptRating_reasons_chk/);
    }
    expect(await bad(`ARRAY['too_long']`, 'up')).toMatch(/PromptRating_reasons_chk/);
    expect(await bad('NULL')).toMatch(/null value/);
    expect(await bad(`'{}'`, 'meh')).toMatch(/PromptRating_rating_chk/);
  });

  it('no column of either table accepts a sentence', async () => {
    const S = `'${SENTENCE}'`;
    // columns the app may write
    expect(await direct('id,user_id,trace_id,rating', `${S},'ua','TRC-3','up'`)).toMatch(/PromptRating_codes_chk/);
    expect(await direct('id,user_id,trace_id,rating', `'x','ua',${S},'up'`)).toMatch(/RATING_TRACE_NOT_FOUND/);
    expect(await direct('id,user_id,trace_id,rating', `'x','ua','TRC-3',${S}`)).toMatch(/PromptRating_rating_chk/);
    // columns only the database fills
    for (const c of ['target_type', 'depth', 'model_target', 'prompt_version', 'created_at', 'updated_at']) {
      expect(await direct(`id,user_id,trace_id,rating,${c}`, `'x','ua','TRC-3','up',${S}`), c).toMatch(/_at$/.test(c) ? /invalid input syntax for type timestamp/ : /permission denied/);
    }
    // the owner role too: what the caller sends for the copied columns is replaced
    await db.query(`INSERT INTO "PromptRating"(id,user_id,trace_id,rating,target_type,depth,model_target,prompt_version) VALUES ('own','ua','TRC-3','up',${S},${S},${S},${S})`);
    const [own] = await rows(db, `SELECT * FROM "PromptRating" WHERE id = 'own'`);
    expect(JSON.stringify(own)).not.toMatch(/Ada/);
    // the new columns of "Trace"
    await asApp(async () => {
      for (const i of [7, 8, 9, 10]) {
        const over = Array(11).fill(undefined); over[i] = SENTENCE;
        await expect(doc(db, `TRC-s${i}`, 'ua', over), String(i)).rejects.toThrow(/Trace_quality_chk/);
      }
    });
  });

  /** The model name a rating gets when the usage record names this model. */
  const copiedModel = async (model: string) => {
    const id = `TRC-m${++n}`;
    await asApp(() => doc(db, id, 'ua', [undefined, undefined, undefined, model]));
    expect(await save(id, 'ua', 'up'), model).toHaveLength(1); // the rating itself always works
    return (await rows(db, 'SELECT model_target FROM "PromptRating" WHERE trace_id = $1', [id]))[0].model_target;
  };

  it('every model name the server can store is copied as it is', async () => {
    expect(AI_PROVIDERS.length).toBeGreaterThanOrEqual(5);
    // api/_lib/ai.ts stores "name (model)"; ratingsBackend.local.test.ts checks that with the real code
    const real = AI_PROVIDERS.flatMap((p) => [`${p.name} (${p.model})`, p.name, p.model]);
    for (const name of [...real, 'Google Gemini Flash (latest) (gemini-flash-latest)', 'gemini-2.5-flash', 'unavailable']) {
      expect(await copiedModel(name)).toBe(name);
    }
  });

  it('text is not copied as a model name: a sentence, brackets with a sentence, other signs, more than 100 characters', async () => {
    const bad = [SENTENCE, 'my idea is an app for mothers', `Groq (${SENTENCE})`, `Groq GPT-OSS 120B (openai/gpt-oss-120b) ${SENTENCE}`, 'Groq (a) (b) (c)', 'Is it good?', "it's mine", 'a, b',
      'two\nlines', 'two  spaces', ' x', 'x ', '', 'x'.repeat(101), `${'x'.repeat(60)} (${'y'.repeat(60)})`];
    for (const name of bad) expect(await copiedModel(name), name).toBe('other');
    expect(await copiedModel('x'.repeat(100))).toBe('x'.repeat(100));
    // the table refuses it too, also without the trigger that makes the copy
    await doc(db, 'TRC-chk', 'ua');
    await db.query('ALTER TABLE "PromptRating" DISABLE TRIGGER USER');
    for (const name of bad) {
      expect(await errorOf(db, `INSERT INTO "PromptRating"(id,user_id,trace_id,rating,target_type,model_target) VALUES ('chk','ua','TRC-chk','up','writing',$1)`, [name]), name).toMatch(/PromptRating_codes_chk/);
    }
    await db.query('ALTER TABLE "PromptRating" ENABLE TRIGGER USER');
  });

  it('a rating cannot be moved or relabelled, by the app or by the owner role; no TRUNCATE', async () => {
    for (const set of [`user_id = 'ub'`, `trace_id = 'TRC-b'`, `target_type = 'other'`, `created_at = now()`, `id = 'z'`, `model_target = 'z'`]) {
      const sql = `UPDATE "PromptRating" SET ${set} WHERE trace_id = 'TRC-1'`;
      expect(await asApp(() => errorOf(db, sql)), set).toMatch(/permission denied/);
      expect(await errorOf(db, sql), set).toMatch(/ROW_IMMUTABLE/);
    }
    expect(await asApp(() => errorOf(db, 'TRUNCATE "PromptRating"'))).toMatch(/permission denied/);
    expect(await errorOf(db, 'TRUNCATE "PromptRating"')).toMatch(/TRUNCATE_BLOCKED/);
  });

  it('the rating survives "clear my traces", but can no longer be changed', async () => {
    await asApp(() => db.query(`DELETE FROM "Trace" WHERE user_id = 'ua'`));
    expect(await rows(db, `SELECT rating, target_type FROM "PromptRating" WHERE trace_id = 'TRC-1'`)).toEqual([{ rating: 'up', target_type: 'writing' }]);
    expect(await save('TRC-1', 'ua', 'down')).toEqual([]);
  });

  it('cleanup: 180 days, in batches, counted under "traces" so the daily job goes on; the report shows late rows', async () => {
    await db.query('DELETE FROM "PromptRating"');
    for (const [id, days] of [['c1', '181 days'], ['c2', '180 days'], ['c3', '179 days 23 hours'], ['c4', '91 days'], ['c5', '300 days']]) {
      await doc(db, id, 'ua');
      await age(db, id, days);
    }
    const behind = await collectStats(neonLike(db));
    expect(behind.overdue.ratings).toBe(3);
    expect(behind.warnings.join(' ')).toMatch(/cleanup is behind: .*ratings 3/);
    const removed: number[] = [];
    for (let i = 0; i < 3; i++) removed.push(await asApp(async () => Number((await rows(db, 'SELECT * FROM purge_old_logs(2)'))[0].traces)));
    expect(removed).toEqual([2, 1, 0]);
    expect((await rows(db, 'SELECT trace_id FROM "PromptRating" ORDER BY 1')).map((r: any) => r.trace_id)).toEqual(['c3', 'c4']);
    expect((await collectStats(neonLike(db))).warnings).toEqual([]);
  });

  it('deleting the account deletes its ratings and nobody else\'s', async () => {
    expect(await save('TRC-b', 'ub', 'up')).toHaveLength(1);
    const [r] = await asApp(() => rows(db, `SELECT * FROM delete_user_data('ua')`));
    expect(r.deleted_user).toBe(true);
    expect(await rows(db, 'SELECT user_id FROM "PromptRating"')).toEqual([{ user_id: 'ub' }]);
  });
});

describe.skipIf(!PGlite)('0022 before, after and back', () => {
  it('up, retry, down, up: existing rows, functions, rights and time limits are the same as before', async () => {
    const d = new PGlite();
    const a = new Set<string>();
    await migrateUp(d, a, '0021');
    await d.query('CREATE ROLE bedrock_app NOLOGIN');
    await runSql(d, readDbFile('roles.sql'));
    await seedUsers(d);
    await d.query(OLD_TRACE, ['t_before', 'ua']);
    const traces = await rows(d, 'SELECT * FROM "Trace"');
    const file = await rows(d, `SELECT pg_relation_filenode('"Trace"') AS f`);
    const before = await functions(d);

    await migrateUp(d, a, '0022');
    expect(await rows(d, `SELECT pg_relation_filenode('"Trace"') AS f`)).toEqual(file); // same file on disk = not rewritten
    expect(await rows(d, 'SELECT * FROM "Trace"')).toEqual(traces.map((t: any) => ({ ...t, target_type: null, depth: null, prompt_version: null, quality_status: null })));
    expect(await rows(d, `SELECT conname FROM pg_constraint WHERE NOT convalidated`)).toEqual([]);
    await runSql(d, readMigration('0022_prompt_ratings.up.sql')); // a retry changes nothing and does not fail

    await migrateDown(d, a, '0021');
    expect(await functions(d)).toEqual(before);
    expect(await rows(d, 'SELECT * FROM "Trace"')).toEqual(traces);
    expect(await rows(d, `SELECT to_regclass('public."PromptRating"') AS t`)).toEqual([{ t: null }]);
    await migrateUp(d, a, '0022');
    const after = await functions(d);
    for (const f of ['purge_old_logs', 'delete_user_data']) {
      const [x, y] = [before, after].map((l) => l.find((r: any) => r.proname === f));
      expect(y.acl, f).toBe(x.acl);
      expect(y.def, f).toMatch(/SET search_path TO 'public', 'pg_temp'/);
      expect(y.def, f).toMatch(/SET lock_timeout TO '5s'/);
    }
    await d.close();
  });

  it('down refuses while a rating exists and changes nothing', async () => {
    const d = new PGlite();
    await migrateUp(d, new Set<string>());
    await seedUsers(d);
    await doc(d, 'TRC-k', 'ua');
    await d.query(SAVE, ['RAT-k', 'TRC-k', 'ua', 'up', []]);
    await expect(runSql(d, readMigration('0022_prompt_ratings.down.sql'))).rejects.toThrow(/PROMPT_RATINGS_HAVE_DATA/);
    expect(await rows(d, 'SELECT id FROM "PromptRating"')).toEqual([{ id: 'RAT-k' }]);
    expect(await rows(d, `SELECT target_type FROM "Trace"`)).toEqual([{ target_type: 'writing' }]);
    await d.close();
  });

  it('before 0022, and with 0022 but `roles` forgotten: ratings are refused with a known code, all else works', async () => {
    const d = new PGlite();
    const a = new Set<string>();
    await migrateUp(d, a, '0021');
    await d.query('CREATE ROLE bedrock_app NOLOGIN');
    await runSql(d, readDbFile('roles.sql')); // also runs cleanly without 0022
    await seedUsers(d);
    const code = async (sql: string, params: unknown[]) => { try { await d.query(sql, params); return 'ok'; } catch (e: any) { return e.code; } };
    const labelled = (id: string) => [id, 'ua', 'n', 'm', 1, 1, 'success', 'writing', 'short', '2026-12-a', 'passed'];

    await d.query('SET ROLE bedrock_app');
    expect(await code(SAVE, ['R', 'T', 'ua', 'up', []])).toMatch(/^(42P01|42703)$/);
    expect(await code(TRACE, labelled('T1'))).toBe('42703'); // Backend then runs the old insert:
    expect(await code(OLD_TRACE, ['T1', 'ua'])).toBe('ok');

    await d.query('RESET ROLE');
    await migrateUp(d, a, '0022');
    await d.query(TRACE, labelled('T_late'));
    await age(d, 'T_late', '200 days');
    await d.query(`INSERT INTO "SecurityLog"(id,event_type,message,created_at) VALUES ('s','X','m',now() - interval '100 days')`);
    await d.query('SET ROLE bedrock_app');
    expect(await code(SAVE, ['R', 'T1', 'ua', 'up', []])).toBe('42501');
    expect(await code(TRACE, labelled('T2'))).toBe('ok');
    expect(await code(OLD_TRACE, ['T3', 'ua'])).toBe('ok');
    const [p] = await rows(d, 'SELECT * FROM purge_old_logs()'); // the whole cleanup must not stop because of one grant
    expect([Number(p.security_logs), Number(p.traces)]).toEqual([1, 0]);
    expect((await rows(d, `SELECT * FROM delete_user_data('ua')`))[0].deleted_user).toBe(true);
    await d.query('RESET ROLE');
    expect(await rows(d, 'SELECT 1 FROM "PromptRating"')).toEqual([]);
    await d.close();
  });

  it('a dev copy keeps its ratings when personal data is replaced (they hold none)', async () => {
    const d = new PGlite();
    await migrateUp(d, new Set<string>());
    await seedUsers(d);
    await doc(d, 'TRC-d', 'ua');
    await d.query(SAVE, ['RAT-d', 'TRC-d', 'ua', 'up', []]);
    await markDev(neonLike(d));
    await anonymize(neonLike(d));
    expect(await rows(d, 'SELECT id FROM "PromptRating"')).toEqual([{ id: 'RAT-d' }]);
    await d.close();
  });
});
