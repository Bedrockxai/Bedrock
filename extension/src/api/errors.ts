import * as z from 'zod/mini';
import { ErrorReply, type Refusal } from './schemas';

/** Everything that can go wrong and is told to the person. The words are in src/strings/en.ts. */
export const ErrorCode = z.enum([
  'OFFLINE',
  'TIMEOUT',
  'SIGNED_OUT',
  'RATE_LIMITED',
  'QUOTA',
  'TOO_LONG',
  'EMPTY',
  'PROVIDER_DOWN',
  'SERVER_DOWN',
  'CUT_OFF',
  'BAD_RESPONSE',
  'INSERT_FAILED',
  'FIELD_GONE',
  'PAGE_BLOCKED',
  'UNKNOWN',
]);
export type ErrorCode = z.infer<typeof ErrorCode>;

/** An error in the form that is kept with the draft. It holds no text from the server. */
export const UserFacingError = z.object({
  code: ErrorCode,
  /** The time from which it makes sense to try again. */
  retryAt: z.optional(z.number()),
  count: z.optional(z.number()),
  limit: z.optional(z.number()),
  /** Nobody is signed in or the plan is free, so the page with the plans can help. */
  plans: z.optional(z.boolean()),
});
export type UserFacingError = z.infer<typeof UserFacingError>;

export interface ApiErrorDetails {
  retryAfterMs?: number;
  count?: number;
  limit?: number;
  plans?: boolean;
  /** What had arrived before it went wrong. */
  partial?: string;
}

export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly details: ApiErrorDetails;

  constructor(code: ErrorCode, details: ApiErrorDetails = {}) {
    super(code);
    this.name = 'ApiError';
    this.code = code;
    this.details = details;
  }

  /** With the text that had arrived. */
  after(partial: string): ApiError {
    return new ApiError(this.code, { ...this.details, partial });
  }

  forPerson(now: number): UserFacingError {
    const { retryAfterMs, count, limit, plans } = this.details;
    return {
      code: this.code,
      ...(retryAfterMs === undefined ? {} : { retryAt: now + retryAfterMs }),
      ...(count === undefined ? {} : { count }),
      ...(limit === undefined ? {} : { limit }),
      ...(plans ? { plans } : {}),
    };
  }
}

/** The text was refused. Text that was already shown has to go. */
export class RefusedError extends Error {
  readonly refusal: Refusal;

  constructor(refusal: Refusal) {
    super(refusal.reason);
    this.name = 'RefusedError';
    this.refusal = refusal;
  }
}

/** The person pressed stop or went on to something else. */
export class Cancelled extends Error {
  constructor() {
    super('Cancelled');
    this.name = 'Cancelled';
  }
}

const REFUSALS: Record<string, string> = {
  IDEA_NEEDS_DETAIL: 'not_a_request',
  IDEA_NOT_ALLOWED: 'not_allowed',
  IDEA_NEEDS_SUPPORT: 'needs_support',
  // The AI provider's own filter stopped the answer, perhaps after its first words
  AI_CONTENT_BLOCKED: 'not_allowed',
};
/** The server could not look at the allowance or at its data. That does not mean the allowance is used up. */
const OUTAGES = new Set(['QUOTA_SERVICE_UNAVAILABLE', 'RATE_LIMITER_UNAVAILABLE', 'DATABASE_TIMEOUT', 'DATABASE_UNAVAILABLE']);

/** Turns every failed answer of the server into exactly one error. */
export function errorFrom(status: number, raw: unknown, header: (name: string) => string | null = () => null): ApiError | RefusedError {
  const parsed = ErrorReply.safeParse(raw);
  const { code, reason, error, retryAfterSeconds } = parsed.success ? parsed.data : {};
  const seconds = [retryAfterSeconds, Number(header('retry-after'))].find((s): s is number => typeof s === 'number' && Number.isFinite(s) && s > 0);
  const retry = seconds === undefined ? {} : { retryAfterMs: seconds * 1000 };

  if (code && code in REFUSALS) return new RefusedError({ reason: reason ?? REFUSALS[code] ?? 'not_a_request', examples: [], canOverride: false });
  switch (code) {
    case 'RATE_LIMIT_EXCEEDED':
      return new ApiError('RATE_LIMITED', retry);
    case 'FREE_TIER_QUOTA_EXCEEDED':
      return new ApiError('QUOTA', { plans: true });
    case 'PLAN_QUOTA_EXCEEDED':
      return new ApiError('QUOTA');
    case 'AI_USAGE_LIMIT_EXCEEDED':
      // The message is the only place that says whether the plan is a free one
      return new ApiError('QUOTA', { plans: /upgrade/i.test(text(raw, 'message')) });
    case 'ANONYMOUS_DAILY_LIMIT':
      return new ApiError('SIGNED_OUT');
    case 'AI_OUTPUT_TRUNCATED':
      return new ApiError('CUT_OFF');
  }
  if (code && OUTAGES.has(code)) return new ApiError('SERVER_DOWN', retry);
  if (code?.startsWith('AI_')) return new ApiError('PROVIDER_DOWN', retry);

  // Bedrock explains every refusal in JSON. A bare page comes from something in between, such as a hotel's Wi-Fi
  if ((status === 401 || status === 403 || status === 404) && !parsed.success) return new ApiError('SERVER_DOWN');
  if (status === 401) return new ApiError('SIGNED_OUT');
  if (status === 413) return new ApiError('TOO_LONG');
  if (status === 429) return new ApiError('RATE_LIMITED', retry);
  if (status >= 500) return new ApiError('SERVER_DOWN', retry);
  const limit = /at most ([\d,]+) characters/.exec(typeof error === 'string' ? error : '')?.[1];
  if (status === 400 && limit) return new ApiError('TOO_LONG', { limit: Number(limit.replace(/,/g, '')) });
  return new ApiError('UNKNOWN');
}

const text = (raw: unknown, field: string): string => {
  const value: unknown = typeof raw === 'object' && raw !== null ? Reflect.get(raw, field) : undefined;
  return typeof value === 'string' ? value : '';
};
