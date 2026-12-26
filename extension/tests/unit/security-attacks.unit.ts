// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createClient } from '../../src/api/client';
import { RefusedError } from '../../src/api/errors';
import { changePrompt } from '../../src/api/refine';
import { writePrompt } from '../../src/api/synthesize';
import { isSecret } from '../../src/sites/fields';
import { runsOf } from '../../src/lib/reader';
import { get, layout, page } from './dom';

beforeEach(layout);
const load = vi.fn<typeof fetch>();
const client = createClient({ origin: 'https://bedrockxai.com', version: '1', token: async () => null, fetch: load, online: () => true });
const stream = (...events: object[]) => new Response([...events.map((e) => `data: ${JSON.stringify(e)}\n\n`), 'data: [DONE]\n\n'].join(''), { headers: { 'content-type': 'text/event-stream' } });
const input = { idea: 'x', mode: 'coding_agent' as const, questions: [], answers: {} };
const none = { onText: () => undefined, onChecking: () => undefined };

describe('late refusals, exactly as ideaGate.ts:82 sends them', () => {
  it.each([['IDEA_NOT_ALLOWED', 'not_allowed'], ['IDEA_NEEDS_SUPPORT', 'needs_support'], ['IDEA_NEEDS_DETAIL', 'not_a_request']])('%s', async (code, reason) => {
    load.mockResolvedValue(stream({ token: '# A title\n' }, { error: 'words', code, reason, message: 'words' }));
    const error = await writePrompt(client, input, none, new AbortController().signal).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RefusedError);
    expect(error).toMatchObject({ refusal: { reason } });
    expect(JSON.stringify(error)).not.toContain('A title');
  });
  it('a change that is refused', async () => {
    load.mockResolvedValue(new Response(JSON.stringify({ error: 'w', code: 'IDEA_NEEDS_SUPPORT', reason: 'needs_support' }), { status: 422 }));
    await expect(changePrompt(client, { prompt: 'p', instruction: 'i', mode: 'coding_agent' }, new AbortController().signal)).rejects.toMatchObject({ refusal: { reason: 'needs_support' } });
  });
});

describe('boxes for secrets', () => {
  it.each(['API key', 'Secret key', 'api_key', 'Access token', 'client_secret', 'Private key', 'Recovery phrase', 'Seed phrase', 'Aadhaar number', 'PAN number', 'UPI PIN', 'Account number'])('%s', (name) => {
    page(`<textarea id="e" aria-label="${name}"></textarea>`);
    expect(isSecret(get('#e'))).toBe(true);
  });
});

it('a link in a prompt never carries another kind of address', () => {
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'chrome-extension://x/y']) expect(runsOf(`[x](${bad})`).length).toBeGreaterThan(0);
});
