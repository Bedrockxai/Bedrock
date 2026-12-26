import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { testPromptWithMetrics } from '../api';

function stubEnv(options: { plan?: string } = {}) {
  const store = new Map<string, string>();
  if (options.plan) {
    store.set('bedrock_user_profile', JSON.stringify({ plan: options.plan }));
  }
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  };
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('window', {
    localStorage: storage,
    location: { origin: 'https://bedrockxai.com' },
    dispatchEvent: vi.fn(),
  });
  vi.stubGlobal('navigator', {
    userAgent: 'Mozilla/5.0 Chrome/140',
  });
}

const okJsonResponse = (text = 'Benchmarked output') =>
  new Response(JSON.stringify({ text }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

const sseResponse = (tokens: string[]) => {
  const payload = tokens.map((t) => `data: ${JSON.stringify({ token: t })}\n\n`).join('') + 'data: [DONE]\n\n';
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(payload));
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
  });
};

describe('Arena compareSide propagation (OPEN-0173)', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => stubEnv({ plan: 'ultimate' }));

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sends compareSide "A" and "B" to /api/ai/test when running dual Arena tests', async () => {
    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce(okJsonResponse('Answer from model A'))
      .mockResolvedValueOnce(okJsonResponse('Answer from model B'));
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const resA = await testPromptWithMetrics('gemini-2.5-flash', 'Be concise.', 'Explain backoff', undefined, 'A');
    const resB = await testPromptWithMetrics('llama-3.3-70b-versatile', 'Be concise.', 'Explain backoff', undefined, 'B');

    expect(resA.text).toBe('Answer from model A');
    expect(resB.text).toBe('Answer from model B');
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    const [urlA, initA] = fetchSpy.mock.calls[0];
    const [urlB, initB] = fetchSpy.mock.calls[1];
    expect(urlA).toBe('/api/ai/test');
    expect(urlB).toBe('/api/ai/test');
    expect(JSON.parse(String(initA.body)).compareSide).toBe('A');
    expect(JSON.parse(String(initB.body)).compareSide).toBe('B');
  });

  it('streams tokens and still includes compareSide on /api/ai/test', async () => {
    const fetchSpy = vi.fn().mockResolvedValueOnce(sseResponse(['Hello ', 'world']));
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    const chunks: string[] = [];

    const res = await testPromptWithMetrics(
      'gemini-3.5-flash-lite',
      'Be concise.',
      'Explain backoff',
      (t) => chunks.push(t),
      'A'
    );

    expect(res.text).toBe('Hello world');
    expect(chunks).toEqual(['Hello ', 'world']);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('/api/ai/test');
    const body = JSON.parse(String(init.body));
    expect(body.compareSide).toBe('A');
    expect(body.stream).toBe(true);
  });

  it('omits compareSide on single non-Arena test calls even on the free plan', async () => {
    stubEnv();
    const fetchSpy = vi.fn().mockResolvedValueOnce(okJsonResponse('Single test response'));
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    await testPromptWithMetrics('gemini-3.5-flash-lite', 'Be concise.', 'Explain retries');

    const [, init] = fetchSpy.mock.calls[0];
    const parsed = JSON.parse(String(init.body));
    expect('compareSide' in parsed).toBe(false);
  });
});
