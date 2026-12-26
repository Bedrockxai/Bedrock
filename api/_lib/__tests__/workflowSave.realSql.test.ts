import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { loadPglite, migrateUp, readDbFile, rows, runSql, seedUsers } from '../../../tests/db/helper.js';

// Two devices with the same workflow (OPEN-0120): the real route and real SQL on Postgres (PGlite) as the app role.
const h = vi.hoisted(() => ({ db: null as any, user: { id: 'ua' }, before: null as null | ((sql: string) => Promise<void>) }));
vi.mock('@neondatabase/serverless', () => ({
  neon: () => async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.reduce((t, s, i) => t + (i ? `$${i}` : '') + s, '');
    await h.before?.(text);
    return (await h.db.query(text, values)).rows;
  },
}));
vi.mock('../auth.js', () => ({ authenticateRequest: async () => h.user }));
vi.mock('../rateLimiter.js', () => ({ enforceRateLimit: async () => true, getClientIp: () => '203.0.113.7', getRedisClient: () => null }));

import workflows from '../../workflows/index.js';

const PGlite = await loadPglite();
async function call(method: string, body: object = {}, query: object = {}) {
  const r: any = { statusCode: 200, setHeader: () => r };
  r.status = (code: number) => ((r.statusCode = code), r);
  r.json = (value: unknown) => ((r.body = JSON.parse(JSON.stringify(value))), r);
  await workflows({ method, body, query, headers: {} } as any, r);
  return r;
}
const save = (id: string | undefined, title: string, base?: unknown) => call('POST', { ...(id ? { id } : {}), title, nodes: [{ id: title }], edges: [], ...(base === undefined ? {} : { baseUpdatedAt: base }) });
const open = async (id: string) => (await call('GET', {}, { id })).body;
const EXACT = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(\.\d{1,6})?$/;

describe.skipIf(!PGlite)('saving a workflow on two devices', () => {
  beforeAll(async () => {
    vi.stubEnv('DATABASE_URL', 'postgres://pglite-in-memory');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    h.db = new PGlite();
    await migrateUp(h.db, new Set<string>());
    await seedUsers(h.db);
    await h.db.query('CREATE ROLE bedrock_app NOLOGIN');
    await runSql(h.db, readDbFile('roles.sql'));
    await h.db.query('SET ROLE bedrock_app');
  }, 60_000);
  afterAll(async () => {
    await h.db?.close();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('every read and save gives the text to send back; updatedAt stays a date that older clients can read', async () => {
    const made = (await save('dates', 'first')).body;
    const list = (await call('GET')).body.find((w: any) => w.id === made.id);
    const summary = (await call('GET', {}, { summary: '1' })).body.find((w: any) => w.id === made.id);
    const page = (await call('GET', {}, { limit: '50', summary: '1' })).body.items.find((w: any) => w.id === made.id);
    for (const w of [made, await open('dates'), list, summary, page]) {
      expect(w.baseUpdatedAt).toMatch(EXACT);
      expect(w.updatedAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
      expect((await save('dates', 'again', w.baseUpdatedAt)).statusCode, JSON.stringify(w)).toBe(w === made ? 200 : 409);
    }
  });

  it('the second device is told instead of overwriting; with the newer version it can save', async () => {
    const base = (await save('two', 'first')).body.baseUpdatedAt;
    const phone = await save('two', 'phone', base);
    expect(phone.statusCode).toBe(200);
    const laptop = await save('two', 'laptop', base);
    expect(laptop.statusCode).toBe(409);
    expect(laptop.body).toMatchObject({ code: 'WORKFLOW_CHANGED', id: phone.body.id, baseUpdatedAt: phone.body.baseUpdatedAt });
    expect((await open('two')).title).toBe('phone');
    expect((await save('two', 'laptop', laptop.body.baseUpdatedAt)).statusCode).toBe(200);
    expect((await open('two')).title).toBe('laptop');
  });

  it('ten saves in a row on the returned text all work, each with a new one', async () => {
    let base = (await save('row', '0')).body.baseUpdatedAt;
    const seen = new Set([base]);
    for (let i = 1; i <= 10; i++) {
      const r = await save('row', String(i), base);
      expect(r.statusCode).toBe(200);
      seen.add((base = r.body.baseUpdatedAt));
    }
    expect(seen.size).toBe(11);
  });

  it('deleted elsewhere: 409, and it does not come back', async () => {
    const { baseUpdatedAt } = (await save('gone', 'first')).body;
    await call('DELETE', {}, { id: 'gone' });
    const late = await save('gone', 'late', baseUpdatedAt);
    expect([late.statusCode, late.body.code]).toEqual([409, 'WORKFLOW_DELETED']);
    expect((await call('GET', {}, { id: 'gone' })).statusCode).toBe(404);
  });

  it('older clients that send no base: the last save wins, and a deleted workflow is stored again, as before', async () => {
    await save('old', 'one');
    expect((await save('old', 'two')).statusCode).toBe(200);
    expect((await save('old', 'three', null)).statusCode).toBe(200);
    expect((await open('old')).title).toBe('three');
    await call('DELETE', {}, { id: 'old' });
    expect((await save('old', 'four')).statusCode).toBe(200);
    expect((await save(undefined, 'without an id')).statusCode).toBe(200);
  });

  it('a base that is not ours is a 400 and changes nothing', async () => {
    const { baseUpdatedAt } = (await save('odd', 'first')).body;
    for (const base of ['', 'yesterday', 7, {}, [baseUpdatedAt], `${baseUpdatedAt}' OR 1=1`, '2026-02-30 05:00:00', '2026-13-01 05:00:00', new Date().toISOString()]) {
      const r = await save('odd', 'changed', base);
      expect([r.statusCode, r.body.code], JSON.stringify(base)).toEqual([400, 'INVALID_BASE']);
    }
    expect((await save(undefined, 'new', baseUpdatedAt)).statusCode).toBe(400);
    expect((await open('odd')).title).toBe('first');
  });

  it("another account learns nothing about somebody's workflow", async () => {
    const mine = (await save('mine', 'first')).body;
    h.user = { id: 'ub' };
    try {
      const r = await save(mine.id, 'stolen', mine.baseUpdatedAt);
      expect([r.statusCode, r.body.code]).toEqual([409, 'WORKFLOW_DELETED']);
      expect(JSON.stringify(r.body)).not.toContain(mine.id);
    } finally {
      h.user = { id: 'ua' };
    }
    expect((await open('mine')).title).toBe('first');
  });

  it('restore: works, can be undone, and never overwrites a save that lands in between', async () => {
    const first = (await save('back', 'first')).body;
    await save('back', 'second', first.baseUpdatedAt);
    const restored = await call('POST', { id: 'back', version: 1 }, { action: 'restore' });
    expect(restored.body).toMatchObject({ title: 'first', restoredVersion: 1, baseUpdatedAt: expect.stringMatching(EXACT) });
    expect((await save('back', 'third', restored.body.baseUpdatedAt)).statusCode).toBe(200);
    expect((await call('GET', {}, { action: 'versions', id: 'back' })).body.versions.map((v: any) => v.title)).toEqual(['third', 'first', 'second', 'first']);

    // Somebody saves (or deletes) after the restore has read the workflow, before it writes
    for (const [change, code] of [
      [`UPDATE "BranchingTree" SET title = 'meanwhile', updated_at = updated_at + interval '1 second' WHERE id = '${first.id}'`, 'WORKFLOW_CHANGED'],
      [`DELETE FROM "BranchingTree" WHERE id = '${first.id}'`, 'WORKFLOW_DELETED'],
    ]) {
      h.before = async (sql) => {
        if (!sql.includes('UPDATE "BranchingTree"')) return;
        h.before = null;
        await h.db.query(change);
      };
      const late = await call('POST', { id: 'back', version: 1 }, { action: 'restore' });
      expect([late.statusCode, late.body.code]).toEqual([409, code]);
      expect((await rows(h.db, `SELECT title FROM "BranchingTree" WHERE id = '${first.id}'`)).map((r) => r.title)).toEqual(code === 'WORKFLOW_CHANGED' ? ['meanwhile'] : []);
    }
  });
});
