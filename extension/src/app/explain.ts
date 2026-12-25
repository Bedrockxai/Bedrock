import type { UserFacingError } from '../api/errors';
import { SIGN_IN } from '../config';
import type { Refusal } from '../api/schemas';
import { en } from '../strings/en';

/** A title and a sentence for a text that Bedrock did not work on. */
export function explainRefusal({ reason }: Refusal, what: 'idea' | 'change'): readonly [string, string] {
  const { not_allowed, needs_support, off_topic } = en.refusal;
  return { not_allowed, needs_support, off_topic }[reason] ?? en.refusal[what];
}

/** What went wrong, in one or two sentences. */
export function explain({ code, retryAt, count, limit }: UserFacingError, now: number): string {
  if (code === 'SIGNED_OUT' && !SIGN_IN) return en.error.signedOutWeb;
  return en.error.messages[code]({
    ...(retryAt === undefined ? {} : { waitMs: Math.max(0, retryAt - now) }),
    ...(count === undefined ? {} : { count }),
    ...(limit === undefined ? {} : { limit }),
  });
}
