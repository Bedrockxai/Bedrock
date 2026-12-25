import { describe, expect, it } from 'vitest';
import { ErrorCode } from '../../src/api/errors';
import { explain, explainRefusal } from '../../src/app/explain';
import { en, outer } from '../../src/strings/en';

/** Every sentence a person can see. Functions get an example of what they are called with. */
function* sentences(value: unknown, path = 'en'): Generator<[string, string]> {
  if (typeof value === 'string') yield [path, value];
  else if (typeof value === 'function') yield [path, String((value as (...args: unknown[]) => unknown)(...(path.includes('.error.messages.') ? [{ waitMs: 2000, count: 5000, limit: 4000 }] : [3, 4])))];
  else if (value && typeof value === 'object') for (const [key, inner] of Object.entries(value)) yield* sentences(inner, `${path}.${key}`);
}
const all = [...sentences(en), ...sentences(outer, 'outer')];

describe('the words of the panel', () => {
  it('follow the rules for public text', () => {
    expect(all.length).toBeGreaterThan(150);
    for (const [path, text] of all) {
      expect(text, path).not.toMatch(/\p{Extended_Pictographic}/u);
      expect(text, path).not.toMatch(/amazon|\baws\b|no limits?\b|unlimited|no subscription|revolution|supercharge|effortless/i);
      expect(text, path).not.toMatch(/^\s|\s$|\s{2}|undefined|NaN|!/);
      // One kind of apostrophe
      expect(text, path).not.toContain("'");
    }
  });
});

describe('what went wrong', () => {
  it('is said in a sentence for every code', () => {
    for (const code of ErrorCode.options) expect(explain({ code }, 0), code).toMatch(/^[A-Z].+\.$/);
  });

  it('counts the wait down', () => {
    const busy = { code: 'RATE_LIMITED', retryAt: 100_000 } as const;
    expect(explain(busy, 0)).toBe('Too many requests right now. Try again in 2 minutes.');
    expect(explain(busy, 55_000)).toBe('Too many requests right now. Try again in 45 seconds.');
    expect(explain(busy, 99_500)).toBe('Too many requests right now. Try again in 1 second.');
    expect(explain(busy, 100_000)).toBe('Too many requests right now. Try again now.');
    expect(explain(busy, 200_000)).toBe('Too many requests right now. Try again now.');
  });

  it('says how long the text is and may be', () => {
    expect(explain({ code: 'TOO_LONG', count: 4312, limit: 4000 }, 0)).toBe('That’s 4,312 characters. The limit is 4,000.');
    expect(explain({ code: 'TOO_LONG', limit: 4000 }, 0)).toBe('That’s too long. The limit is 4,000 characters.');
  });

  it('explains a refusal by its reason, and an unknown one by what the text was', () => {
    const refusal = (reason: string) => ({ reason, examples: [], canOverride: false });
    expect(explainRefusal(refusal('needs_support'), 'idea')[1]).toContain('14416');
    expect(explainRefusal(refusal('not_allowed'), 'change')).toBe(en.refusal.not_allowed);
    expect(explainRefusal(refusal('something new'), 'idea')).toBe(en.refusal.idea);
    expect(explainRefusal(refusal('something new'), 'change')).toBe(en.refusal.change);
  });
});
