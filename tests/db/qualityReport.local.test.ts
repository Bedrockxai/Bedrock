// In-memory Postgres (PGlite) tests for the "Prompt quality" block of `node db/stats.mjs` (db/lib/qualityReport.mjs).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadPglite, migrateUp, neonLike, rows, seedUsers } from './helper';
// @ts-ignore plain .mjs without types
import { collectQualityReport, documentsSql, qualityReportLines, ratingsSql } from '../../db/lib/qualityReport.mjs';

const PGlite = await loadPglite();

describe.skipIf(!PGlite)('prompt quality report', () => {
  let db: any;
  let n = 0;
  beforeEach(async () => {
    db = new PGlite();
    await migrateUp(db, new Set<string>());
    await seedUsers(db);
  });
  afterEach(async () => { await db?.close(); });

  /** `count` documents of one kind, `age` old; `rate` = how many of them get this rating. */
  const docs = async (count: number, type: string | null, status: string | null, o: { age?: string; version?: string; user?: string; rate?: number; rating?: string; reasons?: string } = {}) => {
    const { age = '1 day', version = '2026-12-a', user = 'ua', rate = 0, rating = 'up', reasons = '{}' } = o;
    const p = `d${++n}_`;
    await db.query(`INSERT INTO "Trace" SELECT '${p}'||g, $1, 'n', 'm', 1, 1, 'success', (now() AT TIME ZONE 'UTC') - $2::interval, $3::text, 'short', $4::text, $5::text
      FROM generate_series(1, ${count}) g`, [user, age, type, type && version, status]);
    if (rate) await db.query(`INSERT INTO "PromptRating"(id,user_id,trace_id,rating,reasons,created_at)
      SELECT '${p}r'||g, $1, '${p}'||g, $2, $3::text[], now() - $4::interval FROM generate_series(1, ${rate}) g`, [user, rating, reasons, age]);
  };
  const report = () => collectQualityReport(neonLike(db));
  const type = (r: any, days: number, name: string) => r.windows.find((w: any) => w.days === days).types.find((t: any) => t.name === name);

  it('counts per type and window; other AI calls and older rows are left out', async () => {
    await docs(8, 'writing', 'passed');
    await docs(1, 'writing', 'improved');
    await docs(1, 'writing', 'needs_attention');
    await docs(5, 'writing', 'passed', { age: '20 days' });
    await docs(2, 'coding_agent', 'passed', { user: 'ub' });
    await docs(1, 'coding_agent', null);
    await docs(9, 'writing', 'passed', { age: '31 days' });
    await docs(30, null, null); // questions, refine: not documents
    const r = await report();
    expect(type(r, 7, 'writing')).toMatchObject({ documents: 10, passed: 8, improved: 1, needsAttention: 1 });
    expect(type(r, 30, 'writing')).toMatchObject({ documents: 15, passed: 13 });
    expect(r.windows[0].types.map((t: any) => t.name)).toEqual(['writing', 'coding_agent']);
    const text = qualityReportLines(r).join('\n');
    expect(text).toMatch(/writing +10 document\(s\): passed 80\.0%, improved 10\.0%, needs_attention 10\.0% \| 0 rating\(s\): too few to judge/);
    expect(text).toMatch(/coding_agent +3 document\(s\): passed 100\.0%.*\(1 without a check result\)/);
  });

  it('19 ratings: "too few to judge"; from 20 on a share; the three most common reasons', async () => {
    await docs(13, 'writing', 'passed', { rate: 13 });
    await docs(3, 'writing', 'passed', { rate: 3, rating: 'down', reasons: '{too_long,wrong_facts,too_generic}' });
    await docs(2, 'writing', 'passed', { rate: 2, rating: 'down', reasons: '{too_long,wrong_facts}' });
    await docs(1, 'writing', 'passed', { rate: 1, rating: 'down', reasons: '{too_long,not_what_i_meant}' });
    let text = qualityReportLines(await report()).join('\n');
    expect(text).toMatch(/19 rating\(s\): too few to judge; reasons: too_long 6, wrong_facts 5, too_generic 3$/m);
    expect(text).not.toMatch(/thumbs up/);
    await docs(1, 'writing', 'passed', { rate: 1, rating: 'down' }); // the 20th, without a reason
    text = qualityReportLines(await report()).join('\n');
    expect(text).toMatch(/20 rating\(s\): thumbs up 65\.0%; reasons: too_long 6/);
  });

  it('the same numbers per prompt version, newest first, also when the records behind the ratings are gone', async () => {
    await docs(4, 'writing', 'passed', { rate: 2 });
    await docs(3, 'no_code', 'improved', { version: '2026-12-b', rate: 1, rating: 'down', reasons: '{too_short}' });
    const before = (await report()).windows[0].versions;
    expect(before.map((v: any) => [v.name, v.documents, v.improved, v.ratings, v.up])).toEqual([['2026-12-b', 3, 3, 1, 0], ['2026-12-a', 4, 0, 2, 2]]);
    await db.query('DELETE FROM "Trace"');
    const after = (await report()).windows[0].versions;
    expect(after.map((v: any) => [v.name, v.documents, v.ratings, v.up])).toEqual([['2026-12-b', 0, 1, 0], ['2026-12-a', 0, 2, 2]]);
  });

  it('warns when more than 10% needed a second AI run, from 20 documents on', async () => {
    await docs(18, 'writing', 'passed');
    await docs(2, 'writing', 'improved'); // exactly 10%: fine
    await docs(5, 'no_code', 'improved'); // 100%, but only 5 documents
    expect((await report()).warnings).toEqual([]);
    await docs(1, 'writing', 'improved');
    const { warnings } = await report();
    expect(warnings).toHaveLength(2); // 7 and 30 days
    expect(warnings[0]).toMatch(/writing: 3 of 21 documents \(14\.3%\) in 7 days needed a second AI run/);
  });

  it('shows no account id and never asks for one', async () => {
    await db.query(`INSERT INTO "User"(id,email,password_hash,name,updated_at) VALUES ('user_secret123','s@x.test','x','Ada',now())`);
    await docs(25, 'writing', 'improved', { user: 'user_secret123', rate: 25 });
    const r = await report();
    expect(JSON.stringify(r) + qualityReportLines(r).join()).not.toMatch(/user_|secret|Ada|x\.test/);
    expect(documentsSql(7) + ratingsSql(7)).not.toMatch(/user_id|email|trace_id/);
  });

  it('empty database, and a database without 0022: a plain sentence, no error, no warning', async () => {
    expect(qualityReportLines(await report()).join('\n')).toMatch(/last 7 days: no documents and no ratings/);
    const d = new PGlite();
    await migrateUp(d, new Set<string>(), '0021');
    const r = await collectQualityReport(neonLike(d));
    expect(r.warnings).toEqual([]);
    expect(qualityReportLines(r)).toEqual(['Prompt quality: not measured yet (migration 0022 is not applied here).']);
    await d.close();
  });

  it('cost: 90,000 usage records over 90 days, 9,000 ratings over 180 days', async () => {
    await db.query('ALTER TABLE "Trace" DISABLE TRIGGER USER'); // daily cap (0015): not what is tested here
    await db.query(`INSERT INTO "Trace" SELECT 't'||g, 'ua', 'n', 'm', 1, 1, 'success', (now() AT TIME ZONE 'UTC') - g * interval '86.4 seconds',
      CASE WHEN g % 3 = 0 THEN 'writing' END, 'short', CASE WHEN g % 3 = 0 THEN '2026-12-a' END, CASE WHEN g % 3 = 0 THEN 'passed' END FROM generate_series(1, 90000) g`);
    await db.query(`INSERT INTO "PromptRating"(id,user_id,trace_id,rating,created_at) SELECT 'r'||g, 'ua', 't'||(g*3), 'up', now() - g * interval '1728 seconds' FROM generate_series(1, 9000) g`);
    await db.query('ALTER TABLE "Trace" ENABLE TRIGGER USER');
    await db.query('VACUUM ANALYZE');
    const cost = async (sql: string) => {
      const plan = (await rows(db, `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${sql}`))[0]['QUERY PLAN'][0];
      return { pages: plan.Plan['Shared Hit Blocks'] + plan.Plan['Shared Read Blocks'], ms: Math.round(plan['Execution Time']), index: /"Index Name": ?"([^"]+)"/.exec(JSON.stringify(plan))?.[1] };
    };
    const size = async (t: string) => Number((await rows(db, `SELECT relpages AS p FROM pg_class WHERE relname = '${t}'`))[0].p);
    const result = { trace: await size('Trace'), t7: await cost(documentsSql(7)), t30: await cost(documentsSql(30)),
      rating: await size('PromptRating'), r7: await cost(ratingsSql(7)), r30: await cost(ratingsSql(30)) };
    console.log(JSON.stringify(result));
    expect(result.t7.index).toMatch(/created_at/);
    expect(result.t7.pages).toBeLessThan(result.trace / 5);
    expect(result.r7.index).toBe('PromptRating_created_at_idx');
  });
});
