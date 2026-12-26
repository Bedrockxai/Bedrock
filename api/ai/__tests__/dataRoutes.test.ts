import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Data routes (prompts, workflows, traces, profile, health) with a mocked database: no real queries run.
const h = vi.hoisted(() => {
  const state = {
    calls: [] as Array<{ text: string; values: unknown[] }>,
    responder: (_text: string, _values: unknown[]): unknown => [],
    user: { id: 'user_A', email: 'a@example.com', name: 'Alice', role: 'Architect', plan: 'Free Plan' } as any,
    redis: null as any,
    rateLimitAllowed: true,
  };
  const sql = (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join('$').replace(/\s+/g, ' ').trim();
    state.calls.push({ text, values });
    try {
      return Promise.resolve(state.responder(text, values));
    } catch (err) {
      return Promise.reject(err);
    }
  };
  return { state, sql, authenticateRequest: vi.fn(async () => state.user) };
});

vi.mock('../../_lib/auth.js', () => ({ authenticateRequest: h.authenticateRequest }));
vi.mock('../../_lib/rateLimiter.js', () => ({
  enforceRateLimit: vi.fn(async () => h.state.rateLimitAllowed),
  getRedisClient: () => h.state.redis,
  getClientIp: () => '203.0.113.7',
}));
vi.mock('../../_lib/db.js', () => ({ getDb: () => h.sql }));

import prompts from '../../prompts/index.js';
import workflows from '../../workflows/index.js';
import traces from '../../traces/index.js';
import profile from '../../user/profile.js';
import { encodeCursor, decodeCursor, serverRowId } from '../../_lib/dataHttp.js';

function mockReq(method: string, body: Record<string, unknown> = {}, query: Record<string, string> = {}) {
  return { method, body, query, headers: {} } as any;
}

function mockRes() {
  const res: any = { statusCode: 200, body: undefined };
  res.status = vi.fn((c: number) => {
    res.statusCode = c;
    return res;
  });
  res.json = vi.fn((b: unknown) => {
    res.body = b;
    return res;
  });
  res.setHeader = vi.fn();
  return res;
}

const sqlTexts = () => h.state.calls.map((c) => c.text);

beforeEach(() => {
  h.state.calls = [];
  h.state.responder = () => [];
  h.state.user = { id: 'user_A', email: 'a@example.com', name: 'Alice', role: 'Architect', plan: 'Free Plan' };
  h.state.redis = null;
  h.state.rateLimitAllowed = true;
  h.authenticateRequest.mockClear();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('paged lists: GET /api/prompts and GET /api/workflows', () => {
  const promptRow = (n: number, extra: Record<string, unknown> = {}) => ({
    id: `p${n}`,
    title: `title ${n}`,
    snippet: `snippet ${n}`,
    full_content: `full text ${n}`,
    content_length: 11,
    tags: '["a"]',
    target_type: 'General',
    created_at: '2026-11-02T05:00:00.000Z',
    updated_at: `2026-11-02T05:00:0${n}.000Z`,
    cursor_ts: `2026-11-02 05:00:0${n}.${n}00`,
    ...extra,
  });
  const workflowRow = (n: number, extra: Record<string, unknown> = {}) => ({
    id: `w${n}`,
    title: `workflow ${n}`,
    nodes: '[{"id":"n1"}]',
    edges: '[]',
    size_chars: 15,
    created_at: '2026-11-02T05:00:00.000Z',
    updated_at: `2026-11-02T05:00:0${n}.000Z`,
    cursor_ts: `2026-11-02 05:00:0${n}.${n}00`,
    ...extra,
  });
  const lastQuery = () => h.state.calls[h.state.calls.length - 1];

  describe('prompts', () => {
    it('with no parameters answers the whole list as a plain array, exactly as before', async () => {
      h.state.responder = () => [promptRow(2), promptRow(1)];
      const res = mockRes();
      await prompts(mockReq('GET'), res);

      expect(res.statusCode).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body).toHaveLength(2);
      expect(res.body[0]).toMatchObject({ id: 'p2', title: 'title 2', fullContent: 'full text 2', tags: ['a'], targetType: 'General' });
      expect(lastQuery().text).toBe('SELECT * FROM "Prompt" WHERE user_id = $ ORDER BY updated_at DESC');
    });

    it('?limit= answers one page { items, nextCursor }: one extra row is read to know whether more exist', async () => {
      h.state.responder = () => [promptRow(3), promptRow(2), promptRow(1)];
      const res = mockRes();
      await prompts(mockReq('GET', {}, { limit: '2' }), res);

      expect(res.statusCode).toBe(200);
      expect(res.body.items.map((i: any) => i.id)).toEqual(['p3', 'p2']);
      expect(res.body.items[0].fullContent).toBe('full text 3');
      // the cursor points at the LAST item shown (p2), not at the extra row
      expect(decodeCursor(res.body.nextCursor)).toEqual({ ts: '2026-11-02 05:00:02.200', id: 'p2' });
      // user id, no cursor (twice, null), no cursor id, limit + 1
      expect(lastQuery().values).toEqual(['user_A', null, null, null, 3]);
      expect(lastQuery().text).toContain('ORDER BY updated_at DESC, id DESC');
    });

    it('the last page has no nextCursor', async () => {
      h.state.responder = () => [promptRow(2), promptRow(1)];
      const res = mockRes();
      await prompts(mockReq('GET', {}, { limit: '2' }), res);
      expect(res.body.items).toHaveLength(2);
      expect(res.body.nextCursor).toBeNull();

      h.state.responder = () => [];
      const empty = mockRes();
      await prompts(mockReq('GET', {}, { limit: '2' }), empty);
      expect(empty.body).toEqual({ items: [], nextCursor: null });
    });

    it('?cursor= continues after that row: the timestamp and id go to the database as values, never into the SQL text', async () => {
      const cursor = encodeCursor('2026-11-02 05:00:02.200', 'p2');
      h.state.responder = () => [promptRow(1)];
      const res = mockRes();
      await prompts(mockReq('GET', {}, { limit: '5', cursor }), res);

      expect(res.body.items.map((i: any) => i.id)).toEqual(['p1']);
      expect(lastQuery().values).toEqual(['user_A', '2026-11-02 05:00:02.200', '2026-11-02 05:00:02.200', 'p2', 6]);
      expect(lastQuery().text).not.toContain('05:00:02');
    });

    it('?summary=1 leaves the prompt text out and says how long it is', async () => {
      h.state.responder = () => [promptRow(1)];
      const res = mockRes();
      await prompts(mockReq('GET', {}, { limit: '5', summary: '1' }), res);

      expect(lastQuery().text).toContain('char_length(full_content) AS content_length');
      expect(lastQuery().text).not.toMatch(/\bfull_content,/);
      expect(res.body.items[0]).toMatchObject({ id: 'p1', contentLength: 11, snippet: 'snippet 1' });
      expect(res.body.items[0]).not.toHaveProperty('fullContent');

      // also without paging: a plain array without the text
      const plain = mockRes();
      await prompts(mockReq('GET', {}, { summary: '1' }), plain);
      expect(Array.isArray(plain.body)).toBe(true);
      expect(plain.body[0]).not.toHaveProperty('fullContent');
    });

    it('clamps a very large limit to 100', async () => {
      h.state.responder = () => [];
      await prompts(mockReq('GET', {}, { limit: '5000' }), mockRes());
      expect(lastQuery().values.at(-1)).toBe(101);
    });

    it('rejects a bad limit or cursor with 400 and runs no query', async () => {
      const badQueries: Array<Record<string, string>> = [{ limit: '0' }, { limit: 'abc' }, { limit: '-3' }, { limit: '2', cursor: 'garbage' }];
      for (const query of badQueries) {
        const res = mockRes();
        await prompts(mockReq('GET', {}, query), res);
        expect(res.statusCode, JSON.stringify(query)).toBe(400);
        expect(res.body.code).toBe('INVALID_LIST_QUERY');
      }
      expect(h.state.calls).toHaveLength(0);
    });

    it('?id= returns one prompt with its full text, only if it is the caller\'s', async () => {
      h.state.responder = () => [promptRow(1)];
      const found = mockRes();
      await prompts(mockReq('GET', {}, { id: 'p1' }), found);
      expect(found.statusCode).toBe(200);
      expect(found.body).toMatchObject({ id: 'p1', fullContent: 'full text 1' });
      expect(lastQuery().values).toEqual(['p1', serverRowId('user_A', 'p1'), 'user_A']);
      expect(lastQuery().text).toContain('user_id =');

      h.state.responder = () => [];
      const missing = mockRes();
      await prompts(mockReq('GET', {}, { id: 'someone_elses' }), missing);
      expect(missing.statusCode).toBe(404);
      expect(missing.body.code).toBe('PROMPT_NOT_FOUND');
    });

    it('a prompt with damaged tags does not break the list', async () => {
      h.state.responder = () => [promptRow(2, { tags: '{not json' }), promptRow(1)];
      const res = mockRes();
      await prompts(mockReq('GET'), res);
      expect(res.statusCode).toBe(200);
      expect(res.body[0].tags).toEqual([]);
      expect(res.body[1].tags).toEqual(['a']);
    });
  });

  describe('workflows', () => {
    it('with no parameters answers the whole list as a plain array, exactly as before', async () => {
      h.state.responder = () => [workflowRow(2), workflowRow(1)];
      const res = mockRes();
      await workflows(mockReq('GET'), res);

      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body[0]).toMatchObject({ id: 'w2', name: 'workflow 2', title: 'workflow 2', nodes: [{ id: 'n1' }], edges: [] });
      expect(lastQuery().text).toBe('SELECT *, updated_at::text AS cursor_ts FROM "BranchingTree" WHERE user_id = $ ORDER BY updated_at DESC');
    });

    it('pages like prompts do, with the cursor on the last shown row', async () => {
      h.state.responder = () => [workflowRow(3), workflowRow(2), workflowRow(1)];
      const res = mockRes();
      await workflows(mockReq('GET', {}, { limit: '2' }), res);
      expect(res.body.items.map((i: any) => i.id)).toEqual(['w3', 'w2']);
      expect(res.body.items[0].nodes).toEqual([{ id: 'n1' }]);
      expect(decodeCursor(res.body.nextCursor)).toEqual({ ts: '2026-11-02 05:00:02.200', id: 'w2' });
      expect(lastQuery().values).toEqual(['user_A', null, null, null, 3]);
    });

    it('?summary=1 leaves nodes and edges out and says how big they are', async () => {
      h.state.responder = () => [workflowRow(1)];
      const res = mockRes();
      await workflows(mockReq('GET', {}, { limit: '5', summary: '1' }), res);
      // the graph is measured in the database, never selected
      expect(lastQuery().text).toContain('char_length(nodes) + char_length(edges) AS size_chars');
      expect(lastQuery().text).not.toMatch(/SELECT id, title, nodes/);
      expect(res.body.items[0]).toMatchObject({ id: 'w1', name: 'workflow 1', sizeChars: 15 });
      expect(res.body.items[0]).not.toHaveProperty('nodes');
      expect(res.body.items[0]).not.toHaveProperty('edges');

      // also without paging
      const plain = mockRes();
      await workflows(mockReq('GET', {}, { summary: '1' }), plain);
      expect(Array.isArray(plain.body)).toBe(true);
      expect(plain.body[0]).toMatchObject({ sizeChars: 15 });
      expect(plain.body[0]).not.toHaveProperty('nodes');
    });

    it('?id= returns one workflow with its graph, or 404', async () => {
      h.state.responder = () => [workflowRow(1)];
      const found = mockRes();
      await workflows(mockReq('GET', {}, { id: 'w1' }), found);
      expect(found.body).toMatchObject({ id: 'w1', nodes: [{ id: 'n1' }] });
      expect(lastQuery().values).toEqual(['w1', serverRowId('user_A', 'w1'), 'user_A']);

      h.state.responder = () => [];
      const missing = mockRes();
      await workflows(mockReq('GET', {}, { id: 'nope' }), missing);
      expect(missing.statusCode).toBe(404);
      expect(missing.body.code).toBe('WORKFLOW_NOT_FOUND');
    });

    it('rejects a bad limit with 400, and a workflow with a damaged graph does not break the list', async () => {
      const bad = mockRes();
      await workflows(mockReq('GET', {}, { limit: '0' }), bad);
      expect(bad.statusCode).toBe(400);
      expect(h.state.calls).toHaveLength(0);

      h.state.responder = () => [workflowRow(2, { nodes: '{broken', edges: 'also broken' }), workflowRow(1)];
      const res = mockRes();
      await workflows(mockReq('GET'), res);
      expect(res.statusCode).toBe(200);
      expect(res.body[0]).toMatchObject({ id: 'w2', nodes: [], edges: [] });
      expect(res.body[1].nodes).toEqual([{ id: 'n1' }]);
    });
  });
});

describe('POST /api/prompts', () => {
  it("never overwrites another user's prompt: the update is scoped to the caller, and a new row gets a server id", async () => {
    h.state.responder = (text) => (text.startsWith('INSERT') ? [{ id: 'x' }] : []);
    const res = mockRes();
    await prompts(mockReq('POST', { id: 'prm_owned_by_B', title: 't', content: 'mine' }), res);

    expect(res.statusCode).toBe(200);
    expect(res.body.id).toBe(serverRowId('user_A', 'prm_owned_by_B'));
    const update = h.state.calls.find((c) => c.text.startsWith('UPDATE'))!;
    expect(update.text).toContain('WHERE id IN ($, $) AND user_id = $');
    expect(update.values).toContain('user_A');
    expect(h.state.calls.find((c) => c.text.startsWith('INSERT'))!.values[0]).toBe(serverRowId('user_A', 'prm_owned_by_B'));
    expect(sqlTexts().some((t) => t.includes('DO UPDATE'))).toBe(false);
    expect(sqlTexts().find((t) => t.startsWith('INSERT'))).toContain('ON CONFLICT (id) DO NOTHING');
  });

  it('updates a prompt the caller owns without inserting', async () => {
    h.state.responder = (text) => (text.startsWith('UPDATE') ? [{ id: 'prm_mine' }] : []);
    const res = mockRes();
    await prompts(mockReq('POST', { id: 'prm_mine', title: 't', content: 'new text' }), res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ id: 'prm_mine', success: true });
    expect(sqlTexts().some((t) => t.startsWith('INSERT'))).toBe(false);
  });

  it('inserts a new prompt (no id sent) without an update attempt', async () => {
    h.state.responder = (text) => (text.startsWith('INSERT') ? [{ id: 'x' }] : []);
    const res = mockRes();
    await prompts(mockReq('POST', { title: 't', content: 'c', tags: ['Coding'] }), res);
    expect(res.statusCode).toBe(200);
    expect(sqlTexts().some((t) => t.startsWith('UPDATE'))).toBe(false);
  });

  it('refuses a new prompt once the user has 2,000 saved', async () => {
    h.state.responder = (text) => (text.startsWith('SELECT COUNT') ? [{ count: 2000 }] : []);
    const res = mockRes();
    await prompts(mockReq('POST', { title: 't', content: 'c' }), res);
    expect(res.statusCode).toBe(409);
    expect(res.body.code).toBe('PROMPT_LIMIT_REACHED');
    expect(h.state.calls.find((c) => c.text.startsWith('INSERT'))!.values).toContain(2000);
  });

  it('rejects over-long content and a non-string id before touching the database', async () => {
    const long = mockRes();
    await prompts(mockReq('POST', { title: 't', content: 'a'.repeat(50_001) }), long);
    expect(long.statusCode).toBe(400);

    const badId = mockRes();
    await prompts(mockReq('POST', { id: { $ne: 1 }, content: 'c' }), badId);
    expect(badId.statusCode).toBe(400);
    expect(h.state.calls).toHaveLength(0);
  });

  it("maps the database's own limits (migration 0003) to clear answers instead of 500", async () => {
    h.state.responder = () => {
      throw Object.assign(new Error('ROW_LIMIT_EXCEEDED: Prompt allows at most 2000 rows per user'), { code: '23514' });
    };
    const full = mockRes();
    await prompts(mockReq('POST', { title: 't', content: 'c' }), full);
    expect(full.statusCode).toBe(409);
    expect(full.body.code).toBe('PROMPT_LIMIT_REACHED');

    h.state.responder = () => {
      throw Object.assign(new Error('new row for relation "Prompt" violates check constraint "Prompt_size_chk"'), { code: '23514' });
    };
    const big = mockRes();
    await prompts(mockReq('POST', { title: 't', content: 'c' }), big);
    expect(big.statusCode).toBe(400);
    expect(big.body.code).toBe('PROMPT_TOO_LARGE');
    expect(JSON.stringify(big.body)).not.toContain('Prompt_size_chk');
  });

  it('rejects ids longer than the database allows (100)', async () => {
    const res = mockRes();
    await prompts(mockReq('POST', { id: 'p'.repeat(101), content: 'c' }), res);
    expect(res.statusCode).toBe(400);
    expect(h.state.calls).toHaveLength(0);
  });

  it('returns a generic message when the database fails', async () => {
    h.state.responder = () => {
      throw new Error('relation "Prompt" column full_content violates constraint xyz');
    };
    const res = mockRes();
    await prompts(mockReq('GET'), res);
    expect(res.statusCode).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('full_content');
  });
});

describe('POST /api/workflows', () => {
  it("never overwrites another user's workflow", async () => {
    h.state.responder = (text) => (text.startsWith('INSERT') ? [{ id: 'x' }] : []);
    const res = mockRes();
    await workflows(mockReq('POST', { id: 'wf_owned_by_B', title: 'x', nodes: [], edges: [] }), res);
    expect(res.statusCode).toBe(200);
    expect(res.body.id).toBe(serverRowId('user_A', 'wf_owned_by_B'));
    expect(h.state.calls.find((c) => c.text.startsWith('UPDATE'))!.values).toContain('user_A');
    expect(sqlTexts().some((t) => t.includes('DO UPDATE'))).toBe(false);
  });

  it('rejects non-array nodes and oversized workflows', async () => {
    const bad = mockRes();
    await workflows(mockReq('POST', { title: 'x', nodes: 'nope' }), bad);
    expect(bad.statusCode).toBe(400);

    const big = mockRes();
    await workflows(mockReq('POST', { title: 'x', nodes: [{ data: 'a'.repeat(500_001) }], edges: [] }), big);
    expect(big.statusCode).toBe(400);
    expect(h.state.calls).toHaveLength(0);
  });

  it('refuses a new workflow once the user has 200 saved', async () => {
    h.state.responder = (text) => (text.startsWith('SELECT COUNT') ? [{ count: 200 }] : []);
    const res = mockRes();
    await workflows(mockReq('POST', { title: 'x', nodes: [], edges: [] }), res);
    expect(res.statusCode).toBe(409);
    expect(res.body.code).toBe('WORKFLOW_LIMIT_REACHED');
  });

  it("maps the database's own limits (migration 0003) to clear answers instead of 500", async () => {
    h.state.responder = () => {
      throw Object.assign(new Error('ROW_LIMIT_EXCEEDED: BranchingTree allows at most 500 rows per user'), { code: '23514' });
    };
    const full = mockRes();
    await workflows(mockReq('POST', { title: 'x', nodes: [], edges: [] }), full);
    expect(full.statusCode).toBe(409);
    expect(full.body.code).toBe('WORKFLOW_LIMIT_REACHED');

    h.state.responder = () => {
      throw Object.assign(new Error('violates check constraint "BranchingTree_size_chk"'), { code: '23514' });
    };
    const big = mockRes();
    await workflows(mockReq('POST', { title: 'x', nodes: [], edges: [] }), big);
    expect(big.statusCode).toBe(400);
    expect(big.body.code).toBe('WORKFLOW_TOO_LARGE');
  });
});

describe('/api/traces', () => {
  const traceRows = () => [
    { id: '1', created_at: '2026-10-30T10:00:00Z', status: 'success', tokens_used: 10, latency_ms: 100, model_target: 'm' },
    { id: '2', created_at: '2026-10-30T10:01:00Z', status: 'error', tokens_used: 0, latency_ms: 50, model_target: 'm' },
  ];
  const isTotals = (text: string) => text.includes('AS total_inferences');

  it('takes the totals over ALL traces in SQL, while the list stays the last 100', async () => {
    h.state.responder = (text) =>
      isTotals(text)
        ? [{ total_inferences: 250, total_tokens: '123456789012', avg_latency: 321, p99_latency: 999, reliability: '97.5', active_models: ['a', 'b', 'c'] }]
        : traceRows();
    const res = mockRes();
    await traces(mockReq('GET'), res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({
      totalInferences: 250,
      totalTokens: 123456789012,
      avgLatency: 321,
      p99Latency: 999,
      reliability: 97.5,
      activeModels: ['a', 'b', 'c'],
      activeModelsCount: 3,
    });
    expect(res.body.traces).toHaveLength(2);
    expect(h.state.calls.find((c) => isTotals(c.text))!.values).toEqual(['user_A']);
    expect(h.state.calls.find((c) => c.text.includes('FROM "Trace"') && !isTotals(c.text))!.text).toContain('LIMIT 100');
  });

  it('falls back to totals over the listed rows when the totals query fails', async () => {
    h.state.responder = (text) => {
      if (isTotals(text)) throw Object.assign(new Error('statement timeout'), { code: '57014' });
      return traceRows();
    };
    const res = mockRes();
    await traces(mockReq('GET'), res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ totalInferences: 2, totalTokens: 10, reliability: 50, activeModelsCount: 1 });
  });

  it("reports server-recorded 'success', 'error' and 'not_a_request' as OK / ERR / OK", async () => {
    h.state.responder = (text) => (isTotals(text) ? [] : [...traceRows(), { ...traceRows()[0], id: '3', status: 'not_a_request' }]);
    const res = mockRes();
    await traces(mockReq('GET'), res);
    expect(res.body.traces.map((t: any) => t.status)).toEqual(['OK', 'ERR', 'OK']);
  });

  it('answers 429 (not 500) when the account hit its daily usage-record limit (migration 0015)', async () => {
    h.state.responder = () => {
      throw Object.assign(new Error('DAILY_TRACE_LIMIT: at most 5000 usage records per user per 24 hours'), { code: '23514' });
    };
    const res = mockRes();
    await traces(mockReq('POST', { node: 'n', model: 'm', tokens: 1, latency: 1 }), res);

    expect(res.statusCode).toBe(429);
    expect(res.body).toMatchObject({ code: 'DAILY_TRACE_LIMIT' });
    expect(typeof res.body.message).toBe('string');
    expect(res.setHeader).toHaveBeenCalledWith('Retry-After', '3600');
    expect(JSON.stringify(res.body)).not.toContain('5000');

    // any other database refusal is still a plain 500 without database text
    h.state.responder = () => {
      throw Object.assign(new Error('violates check constraint "Trace_sanity_chk"'), { code: '23514' });
    };
    const other = mockRes();
    await traces(mockReq('POST', { node: 'n' }), other);
    expect(other.statusCode).toBe(500);
    expect(JSON.stringify(other.body)).not.toContain('Trace_sanity_chk');
  });

  it('keeps client-reported numbers within bounds', async () => {
    const res = mockRes();
    await traces(mockReq('POST', { node: 'n', model: 'm', tokens: -5, latency: 1e12 }), res);
    expect(res.statusCode).toBe(200);
    const insert = h.state.calls.find((c) => c.text.startsWith('INSERT'))!;
    expect(insert.values).toContain(0);
    expect(insert.values).toContain(600_000);
  });

  it('rejects over-long labels', async () => {
    const res = mockRes();
    await traces(mockReq('POST', { node: 'n'.repeat(201) }), res);
    expect(res.statusCode).toBe(400);
    expect(h.state.calls).toHaveLength(0);
  });

  it('is rate limited before authentication or any query', async () => {
    h.state.rateLimitAllowed = false;
    const res = mockRes();
    await traces(mockReq('GET'), res);
    expect(h.authenticateRequest).not.toHaveBeenCalled();
    expect(h.state.calls).toHaveLength(0);
  });
});

describe('GET /api/user/profile', () => {
  it('reads only the columns it returns, never the password hash', async () => {
    h.state.responder = () => [{ id: 'user_A', name: 'Alice', email: 'a@example.com', username: 'alice', created_at: '2026-10-01T00:00:00Z' }];
    const res = mockRes();
    await profile(mockReq('GET'), res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ id: 'user_A', name: 'Alice', username: 'alice' });
    const select = h.state.calls[0].text;
    expect(select).not.toContain('SELECT *');
    expect(select).not.toContain('password_hash');
    for (const column of ['username', 'bio', 'github', 'website', 'subscription_tier', 'joined_date']) {
      expect(select).toContain(column);
    }
  });
});

describe('PUT /api/user/profile', () => {
  it('rejects links that would run code, including obfuscated ones', async () => {
    for (const website of ['javascript:alert(1)', ' JaVa\tScript:alert(1)', 'data:text/html,<b>x</b>']) {
      const res = mockRes();
      await profile(mockReq('PUT', { website }), res);
      expect(res.statusCode).toBe(400);
    }
    expect(h.state.calls).toHaveLength(0);
  });

  it('accepts normal links and handles', async () => {
    const res = mockRes();
    await profile(mockReq('PUT', { website: 'https://example.dev', github: 'octocat', huggingface: 'huggingface.co/someone' }), res);
    expect(res.statusCode).toBe(200);
  });

  it('rejects over-long fields', async () => {
    const res = mockRes();
    await profile(mockReq('PUT', { bio: 'b'.repeat(1001) }), res);
    expect(res.statusCode).toBe(400);
  });

  it('answers 409 instead of 500 when the username is already taken', async () => {
    h.state.responder = () => {
      throw Object.assign(new Error('duplicate key value violates unique constraint "User_username_key"'), { code: '23505' });
    };
    const res = mockRes();
    await profile(mockReq('PUT', { username: 'taken' }), res);
    expect(res.statusCode).toBe(409);
    expect(JSON.stringify(res.body)).not.toContain('User_username_key');
  });

  it('is rate limited', async () => {
    h.state.rateLimitAllowed = false;
    await profile(mockReq('GET'), mockRes());
    expect(h.authenticateRequest).not.toHaveBeenCalled();
  });
});

// Migration 0018 + OPEN-0066: the onboarding wizard's birth date and referral source
describe('profile onboarding fields (birthDate, referralSource)', () => {
  const missingColumn = () => Object.assign(new Error('column "birth_date" does not exist'), { code: '42703' });

  it('GET returns both, as empty text when never set', async () => {
    h.state.responder = () => [{ id: 'user_A', name: 'Alice', email: 'a@example.com', birth_date: '2000-01-31', referral_source: 'youtube' }];
    const res = mockRes();
    await profile(mockReq('GET'), res);
    expect(res.body).toMatchObject({ birthDate: '2000-01-31', referralSource: 'youtube' });
    expect(h.state.calls[0].text).toContain('birth_date, referral_source');

    h.state.responder = () => [{ id: 'user_A', name: 'Alice', email: 'a@example.com', birth_date: null, referral_source: null }];
    const empty = mockRes();
    await profile(mockReq('GET'), empty);
    expect(empty.body).toMatchObject({ birthDate: '', referralSource: '' });
  });

  it('GET still works when the database is behind (migration 0018 or roles.sql not applied): empty answers, no 500', async () => {
    let n = 0;
    h.state.responder = () => {
      // 1st: with plan_expires_at (0020), 2nd: with the onboarding columns (0018), 3rd: neither
      if (n++ < 2) throw missingColumn();
      return [{ id: 'user_A', name: 'Alice', email: 'a@example.com', username: 'alice' }];
    };
    const res = mockRes();
    await profile(mockReq('GET'), res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ username: 'alice', birthDate: '', referralSource: '', planExpiresAt: null, planExpired: false });
    expect(h.state.calls).toHaveLength(3);
    expect(h.state.calls[0].text).toContain('plan_expires_at');
    expect(h.state.calls[1].text).not.toContain('plan_expires_at');
    expect(h.state.calls[1].text).toContain('birth_date');
    expect(h.state.calls[2].text).not.toContain('birth_date');
  });

  it('GET keeps the onboarding answers when only migration 0020 (plan end date) is missing', async () => {
    let n = 0;
    h.state.responder = () => {
      if (n++ === 0) throw missingColumn();
      return [{ id: 'user_A', name: 'Alice', email: 'a@example.com', username: 'alice', birth_date: '2000-01-31', subscription_tier: 'pro', plan: 'Pro Plan' }];
    };
    const res = mockRes();
    await profile(mockReq('GET'), res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ birthDate: '2000-01-31', subscriptionTier: 'pro', plan: 'Pro Plan', planExpiresAt: null });
    expect(h.state.calls).toHaveLength(2);
  });

  it('GET shows a paid plan whose end date has passed as the free plan, and a running one with its end date', async () => {
    h.state.responder = () => [{ id: 'user_A', name: 'Alice', email: 'a@example.com', username: 'alice', subscription_tier: 'ultimate', plan: 'Ultimate Plan', plan_expires_at: new Date(Date.now() - 60_000) }];
    const expired = mockRes();
    await profile(mockReq('GET'), expired);
    expect(expired.body).toMatchObject({ subscriptionTier: 'free', plan: 'Free Plan', planExpired: true });
    expect(typeof expired.body.planExpiresAt).toBe('string');

    const end = new Date(Date.now() + 5 * 86_400_000);
    h.state.responder = () => [{ id: 'user_A', name: 'Alice', email: 'a@example.com', username: 'alice', subscription_tier: 'ultimate', plan: 'Ultimate Plan', plan_expires_at: end }];
    const running = mockRes();
    await profile(mockReq('GET'), running);
    expect(running.body).toMatchObject({ subscriptionTier: 'ultimate', plan: 'Ultimate Plan', planExpired: false, planExpiresAt: end.toISOString() });
  });

  it('GET does not hide other database errors', async () => {
    h.state.responder = () => {
      throw Object.assign(new Error('connection reset'), { code: '08006' });
    };
    const res = mockRes();
    await profile(mockReq('GET'), res);
    expect(res.statusCode).toBe(500);
  });

  it('PUT with only the two answers changes only those columns (nothing else is cleared)', async () => {
    const res = mockRes();
    await profile(mockReq('PUT', { birthDate: '2000-01-31', referralSource: '  youtube  ' }), res);
    expect(res.statusCode).toBe(200);
    expect(h.state.calls).toHaveLength(1);
    const call = h.state.calls[0];
    expect(call.text).toContain('birth_date = CASE WHEN');
    expect(call.text).not.toMatch(/name = |bio = |website = /);
    expect(call.values).toEqual(expect.arrayContaining([true, '2000-01-31', 'youtube', 'user_A']));
  });

  it('PUT with one answer leaves the other one as it is', async () => {
    const res = mockRes();
    await profile(mockReq('PUT', { referralSource: 'friend' }), res);
    expect(res.statusCode).toBe(200);
    // [hasBirthDate, birthDate, hasReferralSource, referralSource, userId]
    expect(h.state.calls[0].values).toEqual([false, null, true, 'friend', 'user_A']);
  });

  it('PUT with an empty value clears the answer', async () => {
    const res = mockRes();
    await profile(mockReq('PUT', { birthDate: '', referralSource: null }), res);
    expect(res.statusCode).toBe(200);
    expect(h.state.calls[0].values).toEqual([true, null, true, null, 'user_A']);
  });

  it('PUT together with the normal profile fields saves both', async () => {
    const res = mockRes();
    await profile(mockReq('PUT', { name: 'Alice', bio: 'hi', birthDate: '1999-12-31' }), res);
    expect(res.statusCode).toBe(200);
    expect(h.state.calls).toHaveLength(2);
    expect(h.state.calls[0].text).toContain('birth_date');
    expect(h.state.calls[1].text).toContain('name = ');
    expect(h.state.calls[1].text).not.toContain('birth_date');
  });

  it('PUT without the new fields never touches the new columns (works before migration 0018)', async () => {
    const res = mockRes();
    await profile(mockReq('PUT', { name: 'Alice', bio: 'hi' }), res);
    expect(res.statusCode).toBe(200);
    expect(h.state.calls).toHaveLength(1);
    expect(h.state.calls[0].text).not.toMatch(/birth_date|referral_source/);
  });

  it.each([
    ['not a date', 'yesterday'],
    ['wrong order', '31-01-2000'],
    ['slashes', '2000/01/31'],
    ['month 13', '2000-13-01'],
    ['day 30 of February', '2000-02-30'],
    ['29 February in a common year', '2001-02-29'],
    ['before 1900', '1899-12-31'],
    ['in the future', '2999-01-01'],
    ['a date with a time', '2000-01-31T00:00:00Z'],
  ])('PUT rejects a birthDate that is %s', async (_label, birthDate) => {
    const res = mockRes();
    await profile(mockReq('PUT', { birthDate }), res);
    expect(res.statusCode).toBe(400);
    expect(String((res.body as any).error)).toMatch(/birthDate/);
    expect(h.state.calls).toHaveLength(0);
  });

  it('PUT accepts real edge dates: a leap day and the first allowed day', async () => {
    for (const birthDate of ['2000-02-29', '1900-01-01']) {
      h.state.calls = [];
      const res = mockRes();
      await profile(mockReq('PUT', { birthDate }), res);
      expect(res.statusCode, birthDate).toBe(200);
    }
  });

  it('PUT enforces the length limits (30 and 100) and plain text', async () => {
    for (const body of [
      { birthDate: '2'.repeat(31) },
      { referralSource: 'r'.repeat(101) },
      { birthDate: 20000131 },
      { referralSource: 5 },
      { referralSource: 'bad\u0000text' },
      { referralSource: 'bad\ntext' },
    ]) {
      const res = mockRes();
      await profile(mockReq('PUT', body), res);
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
    }
    expect(h.state.calls).toHaveLength(0);
    const ok = mockRes();
    await profile(mockReq('PUT', { referralSource: 'r'.repeat(100) }), ok);
    expect(ok.statusCode).toBe(200);
  });

  it('PUT answers 503 with a clear code, and changes nothing, when the database is not ready', async () => {
    h.state.responder = () => {
      throw missingColumn();
    };
    const res = mockRes();
    await profile(mockReq('PUT', { name: 'Alice', birthDate: '2000-01-31' }), res);
    expect(res.statusCode).toBe(503);
    expect(res.body).toMatchObject({ code: 'ONBOARDING_FIELDS_NOT_READY' });
    expect(JSON.stringify(res.body)).not.toMatch(/birth_date|42703|column/);
    // the onboarding statement is first, so the normal save did not run
    expect(h.state.calls).toHaveLength(1);
  });

  it('PUT also treats a missing column right (42501) as "not ready", not as a crash', async () => {
    h.state.responder = () => {
      throw Object.assign(new Error('permission denied for table User'), { code: '42501' });
    };
    const res = mockRes();
    await profile(mockReq('PUT', { referralSource: 'reddit' }), res);
    expect(res.statusCode).toBe(503);
  });
});

// Launch review: a profile save changes only the fields it sends (a { name } save used to set bio, links ... to NULL)
describe('PUT /api/user/profile is a partial update', () => {
  const lastUpdate = () => h.state.calls.filter((c) => c.text.startsWith('UPDATE "User"')).at(-1)!;

  it('a save with only { name } leaves every other field as it is', async () => {
    const res = mockRes();
    await profile(mockReq('PUT', { name: 'Alice Smith' }), res);
    expect(res.statusCode).toBe(200);
    const { text, values } = lastUpdate();
    expect(text).toContain('bio = CASE WHEN $::boolean THEN $::text ELSE bio END');
    // [name set?, name, then (sent?, value) for username, bio, location, organization, github, huggingface, website, user id]
    expect(values).toEqual([true, 'Alice Smith', false, null, false, null, false, null, false, null, false, null, false, null, false, null, 'user_A']);
  });

  it("'' or null clears a field; a field that is not sent is kept", async () => {
    await profile(mockReq('PUT', { bio: '', website: null, location: 'Pune' }), mockRes());
    const { values } = lastUpdate();
    // name not sent -> kept (not reset to the sign-in name)
    expect(values.slice(0, 2)).toEqual([false, null]);
    expect(values.slice(2, 16)).toEqual([false, null, true, null, true, 'Pune', false, null, false, null, false, null, true, null]);
  });

  it('an empty name keeps the current name (the column is required)', async () => {
    await profile(mockReq('PUT', { name: '   ', bio: 'hi' }), mockRes());
    expect(lastUpdate().values.slice(0, 2)).toEqual([false, null]);
  });

  it('an empty body changes nothing at all', async () => {
    const res = mockRes();
    await profile(mockReq('PUT', {}), res);
    expect(res.statusCode).toBe(200);
    expect(h.state.calls.filter((c) => c.text.startsWith('UPDATE'))).toHaveLength(0);
  });

  it('a taken username still answers 409', async () => {
    h.state.responder = () => {
      throw Object.assign(new Error('duplicate key'), { code: '23505' });
    };
    const res = mockRes();
    await profile(mockReq('PUT', { username: 'taken' }), res);
    expect(res.statusCode).toBe(409);
  });
});

describe('POST /api/traces always uses a server id', () => {
  it('ignores an id sent by the client', async () => {
    const res = mockRes();
    await traces(mockReq('POST', { id: 'TRC-someone-elses', node: 'n', model: 'm', tokens: 5, latency: 9 }), res);
    expect(res.statusCode).toBe(200);
    expect(res.body.id).toMatch(/^TRC-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const insert = h.state.calls.find((c) => c.text.startsWith('INSERT INTO "Trace"'))!;
    expect(insert.values[0]).toBe(res.body.id);
    expect(insert.values).not.toContain('TRC-someone-elses');
  });
});

describe('GET /api/health', () => {
  async function loadHealth() {
    vi.resetModules();
    return (await import('../../health.js')).default;
  }

  it('stops when rate limited: no database or Redis probe', async () => {
    const health = await loadHealth();
    h.state.rateLimitAllowed = false;
    const res = mockRes();
    await health(mockReq('GET'), res);
    expect(h.state.calls).toHaveLength(0);
    expect(res.json).not.toHaveBeenCalled();
  });

  it('returns only up/down status, never error text or provider details', async () => {
    const health = await loadHealth();
    h.state.responder = () => {
      throw new Error('password authentication failed for user neondb_owner');
    };
    h.state.redis = { ping: vi.fn(async () => 'PONG') };
    const res = mockRes();
    await health(mockReq('GET'), res);

    // 503, so uptime monitors (they read the HTTP status) raise an alert; it was 200 with "degraded" in the body
    expect(res.statusCode).toBe(503);
    expect(Object.keys(res.body).sort()).toEqual(['billing', 'branching', 'database', 'redis', 'schema', 'status', 'timestamp']);
    expect(res.body).toMatchObject({ status: 'degraded', database: { status: 'error' }, redis: { status: 'connected' } });
    expect(JSON.stringify(res.body)).not.toContain('neondb_owner');
  });

  it('a failing Redis is degraded (503) too, because it stops the API; Redis left out is not', async () => {
    const health = await loadHealth();
    h.state.responder = () => [{ alive: 1, ready: true }];
    h.state.redis = { ping: vi.fn(async () => { throw new Error('ECONNREFUSED upstash-host:6379'); }) };
    const down = mockRes();
    await health(mockReq('GET'), down);
    expect(down.statusCode).toBe(503);
    expect(down.body).toMatchObject({ status: 'degraded', redis: { status: 'error' } });
    expect(JSON.stringify(down.body)).not.toContain('upstash-host');

    const fresh = await loadHealth();
    h.state.redis = null;
    const local = mockRes();
    await fresh(mockReq('GET'), local);
    expect(local.statusCode).toBe(200);
    expect(local.body).toMatchObject({ status: 'ok', redis: { status: 'unconfigured' } });
  });

  it('says which version is live (first 7 characters of the deployed commit), and nothing when Vercel sets none', async () => {
    try {
      vi.stubEnv('VERCEL_GIT_COMMIT_SHA', '4f2a9c81d0e5b7a3c6d1f8e2b9a04c7d5e3f1a2b');
      h.state.responder = () => [{ alive: 1, ready: true }];
      const health = await loadHealth();
      const res = mockRes();
      await health(mockReq('GET'), res);
      expect(res.body.version).toBe('4f2a9c8');
      expect(res.body).toMatchObject({ status: 'ok', database: { status: 'connected' } });

      // something that is not a commit id never reaches the answer
      vi.stubEnv('VERCEL_GIT_COMMIT_SHA', '<script>alert(1)</script>');
      const odd = await loadHealth();
      const oddRes = mockRes();
      await odd(mockReq('GET'), oddRes);
      expect(JSON.stringify(oddRes.body)).not.toContain('script');

      vi.stubEnv('VERCEL_GIT_COMMIT_SHA', '');
      const none = await loadHealth();
      const noneRes = mockRes();
      await none(mockReq('GET'), noneRes);
      expect(noneRes.body).not.toHaveProperty('version');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('answers ok with database and Redis connected, in the shape the k6 test and monitors read (no "services" wrapper)', async () => {
    const health = await loadHealth();
    h.state.responder = () => [{ alive: 1, ready: true }];
    h.state.redis = { ping: vi.fn(async () => 'PONG') };
    const res = mockRes();
    await health(mockReq('GET'), res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', database: { status: 'connected' }, redis: { status: 'connected' } });
    expect(res.body.services).toBeUndefined();
    // tests/k6-wizard-load-test.js: r.json().database?.status === 'connected'
    expect(res.body.database?.status).toBe('connected');
  });

  it('a database behind the code (migration or db/roles.sql not applied) is degraded (503) with schema "outdated"', async () => {
    const health = await loadHealth();
    h.state.redis = null;
    for (const code of ['42703', '42501', '42P01']) {
      const fresh = await loadHealth();
      h.state.responder = (text: string) => {
        if (text.includes('u.plan_expires_at')) throw Object.assign(new Error('column "plan_expires_at" does not exist'), { code });
        return [{ alive: 1, ready: true }];
      };
      const res = mockRes();
      await fresh(mockReq('GET'), res);
      expect(res.statusCode).toBe(503);
      expect(res.body).toMatchObject({ status: 'degraded', database: { status: 'connected' }, schema: { status: 'outdated' } });
      expect(JSON.stringify(res.body)).not.toContain('does not exist');
    }
    // the check reads zero rows: it never loads user data
    const ok = await loadHealth();
    h.state.responder = () => [{ alive: 1, ready: true }];
    const res = mockRes();
    await ok(mockReq('GET'), res);
    expect(res.body.schema).toEqual({ status: 'ok' });
    expect(h.state.calls.find((c) => c.text.includes('u.plan_expires_at'))?.text).toMatch(/LIMIT 0/);
    void health;
  });

  it('a payment that could not be stored is 503; missing Branching tables are only reported', async () => {
    const notReady = (part: string, answer: () => unknown) => (text: string) => (text.includes(part) ? answer() : [{ alive: 1, ready: true }]);
    const fail = () => { throw Object.assign(new Error('column "plan_expires_at" does not exist'), { code: '42703' }); };
    for (const answer of [() => [{ ready: false }], () => [], fail]) {
      h.state.responder = notReady('has_column_privilege', answer);
      const res = mockRes();
      await (await loadHealth())(mockReq('GET'), res);
      expect(res.statusCode).toBe(503);
      expect(res.body).toMatchObject({ status: 'degraded', schema: { status: 'ok' }, billing: { status: 'not_ready' }, branching: { status: 'ready' } });
      expect(JSON.stringify(res.body)).not.toContain('plan_expires_at');

      h.state.responder = notReady('to_regclass', answer);
      const branching = mockRes();
      await (await loadHealth())(mockReq('GET'), branching);
      expect(branching.statusCode).toBe(200);
      expect(branching.body).toMatchObject({ status: 'ok', billing: { status: 'ready' }, branching: { status: 'not_ready' } });
    }
  });

  it('reuses one result for 10 seconds', async () => {
    const health = await loadHealth();
    h.state.responder = () => [{ alive: 1, ready: true }];
    vi.useFakeTimers();
    await health(mockReq('GET'), mockRes());
    await health(mockReq('GET'), mockRes());
    // one probe = "SELECT 1" + schema, billing and Branching (4 queries)
    expect(h.state.calls).toHaveLength(4);

    vi.advanceTimersByTime(10_001);
    const res = mockRes();
    await health(mockReq('GET'), res);
    expect(h.state.calls).toHaveLength(8);
    expect(res.body).toMatchObject({ status: 'ok', database: { status: 'connected' }, redis: { status: 'unconfigured' } });
  });
});
