import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ApiError, RefusedError, errorFrom } from '../../src/api/errors';

const HOUR = 3_600_000;

describe('every answer of the server has exactly one meaning', () => {
  it.each<[string, number, unknown, string, object]>([
    ['too fast', 429, { error: 'Too Many Requests', code: 'RATE_LIMIT_EXCEEDED', limit: 12, remaining: 0, retryAfterSeconds: 41 }, 'RATE_LIMITED', { retryAfterMs: 41_000 }],
    ['free prompts used up', 429, { error: 'Free Tier Limit Reached', code: 'FREE_TIER_QUOTA_EXCEEDED', sessionLimit: 10, resetMs: 5 * HOUR }, 'QUOTA', { plans: true }],
    ['paid prompts used up', 429, { error: 'Plan Limit Reached', code: 'PLAN_QUOTA_EXCEEDED', resetMs: 5 * HOUR }, 'QUOTA', {}],
    ['free questions used up', 429, { code: 'AI_USAGE_LIMIT_EXCEEDED', message: 'You have reached the limit of 100 AI requests per 5 hours. Please try again later, or upgrade for a higher limit.', limit: 100 }, 'QUOTA', { plans: true }],
    ['paid questions used up', 429, { code: 'AI_USAGE_LIMIT_EXCEEDED', message: "You have reached your plan's limit of 1000 AI requests per 5 hours. Please try again later.", limit: 1000 }, 'QUOTA', { plans: false }],
    ['no more use without an account today', 429, { error: 'Sign In Required', code: 'ANONYMOUS_DAILY_LIMIT' }, 'SIGNED_OUT', {}],
    ['429 without a reason', 429, { error: 'x' }, 'RATE_LIMITED', {}],
    ['the allowance could not be checked', 503, { code: 'QUOTA_SERVICE_UNAVAILABLE' }, 'SERVER_DOWN', {}],
    ['the speed limit could not be checked', 503, { code: 'RATE_LIMITER_UNAVAILABLE', retryAfterSeconds: 5 }, 'SERVER_DOWN', { retryAfterMs: 5_000 }],
    ['the database is slow', 503, { code: 'DATABASE_TIMEOUT' }, 'SERVER_DOWN', {}],
    ['no AI provider answers', 503, { code: 'AI_ALL_PROVIDERS_FAILED', retryAfterSeconds: 15 }, 'PROVIDER_DOWN', { retryAfterMs: 15_000 }],
    ['the AI is too slow', 503, { code: 'AI_DEADLINE_EXCEEDED' }, 'PROVIDER_DOWN', {}],
    ['an AI failure this version does not know', 500, { code: 'AI_SOMETHING_NEW' }, 'PROVIDER_DOWN', {}],
    ['the change was too long to finish', 422, { code: 'AI_OUTPUT_TRUNCATED' }, 'CUT_OFF', {}],
    ['the token was refused', 401, { error: 'Unauthorized' }, 'SIGNED_OUT', {}],
    ['a page from the Wi-Fi instead of Bedrock', 403, undefined, 'SERVER_DOWN', {}],
    ['not allowed', 403, { error: 'Forbidden' }, 'UNKNOWN', {}],
    ['a bare 404', 404, undefined, 'SERVER_DOWN', {}],
    ['a crash', 500, { error: 'Internal' }, 'SERVER_DOWN', {}],
    ['a crash without words', 504, undefined, 'SERVER_DOWN', {}],
    ['a text over the limit', 400, { error: 'ideaText must be at most 4000 characters' }, 'TOO_LONG', { limit: 4000 }],
    ['a body over the limit', 413, undefined, 'TOO_LONG', {}],
    ['a wrong request', 400, { error: 'ideaText is required' }, 'UNKNOWN', {}],
  ])('%s', (_, status, body, code, details) => {
    const error = errorFrom(status, body);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code, details });
  });

  // What bedrockxai.com answered on 2026-12-25. All of it is refused before an AI model is asked
  const recorded = JSON.parse(readFileSync('tests/fixtures/api/errors.json', 'utf8')) as { what: string; status: number; body: unknown }[];
  it.each([
    ['questions without an idea', 'UNKNOWN'],
    ['questions about an idea that is too long', 'TOO_LONG'],
    ['a prompt without an idea', 'UNKNOWN'],
    ['a change without a prompt', 'UNKNOWN'],
    ['the wrong method', 'UNKNOWN'],
    ['saved prompts without a token', 'SIGNED_OUT'],
    ['the account without a token', 'SIGNED_OUT'],
    ['a one-time code, before the server knows them', 'SIGNED_OUT'],
  ])('recorded: %s', (what, code) => {
    const answer = recorded.find((r) => r.what === what);
    expect(errorFrom(answer?.status ?? 0, answer?.body)).toMatchObject({ code, details: code === 'TOO_LONG' ? { limit: 4000 } : {} });
  });

  it('uses the header when the body does not say how long to wait', () => {
    expect(errorFrom(429, {}, (name) => (name === 'retry-after' ? '30' : null))).toMatchObject({ details: { retryAfterMs: 30_000 } });
  });

  it.each([
    [{ code: 'IDEA_NEEDS_DETAIL' }, 'not_a_request'],
    [{ code: 'IDEA_NEEDS_DETAIL', reason: 'off_topic' }, 'off_topic'],
    [{ code: 'IDEA_NOT_ALLOWED', reason: 'not_allowed' }, 'not_allowed'],
    [{ code: 'IDEA_NEEDS_SUPPORT' }, 'needs_support'],
    [{ code: 'AI_CONTENT_BLOCKED' }, 'not_allowed'],
  ])('%o is a refusal, not a fault', (body, reason) => {
    const error = errorFrom(422, body);
    expect(error).toBeInstanceOf(RefusedError);
    expect(error).toMatchObject({ refusal: { reason, examples: [], canOverride: false } });
  });
});

it('gives the panel a time instead of a duration, and none of the text', () => {
  const error = new ApiError('RATE_LIMITED', { retryAfterMs: 2_000, partial: 'secret text' });
  expect(error.forPerson(1_000)).toEqual({ code: 'RATE_LIMITED', retryAt: 3_000 });
  expect(new ApiError('TOO_LONG', { count: 5_000, limit: 4_000 }).forPerson(0)).toEqual({ code: 'TOO_LONG', count: 5_000, limit: 4_000 });
  expect(new ApiError('QUOTA', { plans: true }).forPerson(0)).toEqual({ code: 'QUOTA', plans: true });
});
