import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createClient } from '../../src/api/client';
import { createLibrary } from '../../src/api/prompts';

const load = vi.fn<typeof fetch>();
const library = createLibrary(createClient({ origin: 'https://bedrockxai.com', version: '1.0.0', token: async (refused) => (refused === undefined ? 'old' : 'new'), fetch: load, online: () => true }));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const request = (call = 0) => ({ url: load.mock.calls[call]?.[0], method: load.mock.calls[call]?.[1]?.method, token: new Headers(load.mock.calls[call]?.[1]?.headers).get('authorization') });
/** The shape of the server's own list (api/prompts.ts). */
const entry = { id: 'p1', title: ' Plants ', snippet: 'An app', contentLength: 900, tags: ['app'], targetType: 'no_code', createdAt: '2026-12-01T08:00:00.000Z', updatedAt: '2026-12-02T08:00:00.000Z' };

beforeEach(() => load.mockReset());

describe('the prompts in the account', () => {
  it('come page by page, without their texts', async () => {
    load.mockResolvedValueOnce(json({ items: [entry, { ...entry, id: 'p2', title: undefined, targetType: 'something_new' }], nextCursor: 'a/b+c=' }));
    expect(await library.list(null)).toEqual({
      items: [
        { id: 'p1', title: 'Plants', mode: 'no_code', at: Date.parse('2026-12-02T08:00:00Z') },
        { id: 'p2', title: '', mode: 'coding_agent', at: Date.parse('2026-12-02T08:00:00Z') },
      ],
      next: 'a/b+c=',
    });
    expect(request()).toEqual({ url: 'https://bedrockxai.com/api/prompts?limit=30&summary=1', method: 'GET', token: 'Bearer old' });
    load.mockResolvedValueOnce(json({ items: [], nextCursor: null }));
    expect(await library.list('a/b+c=')).toEqual({ items: [], next: null });
    expect(request(1).url).toBe('https://bedrockxai.com/api/prompts?limit=30&summary=1&cursor=a%2Fb%2Bc%3D');
  });

  it('can be read and deleted, and a refused token is no obstacle', async () => {
    load.mockResolvedValueOnce(json({ error: 'x' }, 401)).mockResolvedValueOnce(json({ ...entry, fullContent: '# Plants' }));
    expect(await library.read('p 1&x')).toBe('# Plants');
    expect(request(1)).toEqual({ url: 'https://bedrockxai.com/api/prompts?id=p%201%26x', method: 'GET', token: 'Bearer new' });
    load.mockResolvedValueOnce(json({ success: true }));
    await library.remove('p1');
    expect(request(2)).toEqual({ url: 'https://bedrockxai.com/api/prompts?id=p1', method: 'DELETE', token: 'Bearer old' });
  });

  it('are not made up when the answer has another shape', async () => {
    load.mockImplementation(async () => json({ items: [{ id: 7 }], nextCursor: null }));
    await expect(library.list(null)).rejects.toMatchObject({ code: 'BAD_RESPONSE' });
    load.mockImplementation(async () => json({ ...entry, fullContent: '' }));
    await expect(library.read('p1')).rejects.toMatchObject({ code: 'BAD_RESPONSE' });
  });
});
