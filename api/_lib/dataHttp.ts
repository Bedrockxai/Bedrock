import crypto from 'node:crypto';
import type { VercelResponse } from '@vercel/node';

/** Id for a new saved prompt or workflow when the client sends no id. */
export function newRowId(): string {
  return crypto.randomUUID();
}

/**
 * The server-owned id of a row the client refers to by its own id. The app and released desktop builds name a new
 * prompt locally ("prompt-1730000000") and keep using that name for later saves and deletes, so the name is treated
 * only as a reference: the row's primary key is a UUID derived from (account, name). The same name always reaches the
 * same row of the same account, so repeat saves do not duplicate and deletes still work; two accounts using the same
 * name get different rows, so a client can never pick, or probe for, a key in another account.
 * Formatted as a UUID version 8 (RFC 9562, application-defined).
 */
export function serverRowId(userId: string, clientId: string): string {
  const bytes = crypto.createHash('sha256').update(`bedrock:row-id:v1\0${userId}\0${clientId}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Size and count limits for data saved through the prompts, workflows, traces and profile routes. */
export const DATA_LIMITS = {
  // Matches the database's own id checks (migration 0003: char_length(id) <= 100)
  id: 100,
  // Prompts
  promptTitle: 300,
  promptSnippet: 1_000,
  promptContent: 50_000,
  promptTags: 20,
  promptTag: 60,
  targetType: 100,
  promptsPerUser: 2_000,
  // Workflows (nodes + edges, serialized)
  workflowTitle: 300,
  workflowJsonChars: 500_000,
  workflowsPerUser: 200,
  // Traces
  traceLabel: 200,
  traceTokensMax: 10_000_000,
  traceLatencyMsMax: 600_000,
  // Profile
  profileName: 100,
  profileUsername: 50,
  profileBio: 1_000,
  profileShortText: 100,
  profileLink: 300,
  // Onboarding wizard answers (migration 0018; the database allows 150 and 500)
  profileBirthDate: 30,
  profileReferralSource: 100,
} as const;

/** Paging for the list routes (GET /api/prompts, GET /api/workflows). */
export const LIST_PAGE = { defaultLimit: 50, maxLimit: 100 } as const;

export interface ListCursor {
  /** updated_at of the last row of the previous page, as text from the database (full precision) */
  ts: string;
  id: string;
}

export type ListQuery =
  | { ok: false; error: string }
  | {
      ok: true;
      /** One item by id, with all its content */
      id: string | null;
      /** limit or cursor was sent: answer as { items, nextCursor }. Otherwise the whole list as a plain array (as before). */
      paged: boolean;
      /** Leave out the big fields (prompt text, workflow nodes and edges) */
      summary: boolean;
      limit: number;
      after: ListCursor | null;
    };

// "2026-11-02 05:00:00.123456": what Postgres prints for a timestamp
const CURSOR_TS_RE = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d{1,6})?$/;

/** The exact time of a row as the database prints it; text in this shape is safe to compare in SQL. */
export const isDbTimestamp = (value: unknown): value is string => typeof value === 'string' && CURSOR_TS_RE.test(value);

/** An opaque token for "continue after this row". */
export function encodeCursor(ts: string, id: string): string {
  return Buffer.from(JSON.stringify([ts, id]), 'utf8').toString('base64url');
}

/** Reads a token made by encodeCursor; null for anything else (never throws). */
export function decodeCursor(value: unknown): ListCursor | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > 400) return null;
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    if (!Array.isArray(parsed) || parsed.length !== 2) return null;
    const [ts, id] = parsed;
    if (typeof ts !== 'string' || !CURSOR_TS_RE.test(ts)) return null;
    if (typeof id !== 'string' || id.length === 0 || id.length > DATA_LIMITS.id) return null;
    return { ts, id };
  } catch {
    return null;
  }
}

const firstValue = (v: unknown): unknown => (Array.isArray(v) ? v[0] : v);

/**
 * Reads ?id= ?limit= ?cursor= ?summary= of a list route. With none of id / limit / cursor the route answers
 * exactly as it always did (the whole list), so existing clients keep working.
 */
export function parseListQuery(query: Record<string, unknown> | undefined): ListQuery {
  const q = query ?? {};
  const summary = ['1', 'true'].includes(String(firstValue(q.summary) ?? ''));

  const id = firstValue(q.id);
  if (id !== undefined && id !== '') {
    if (typeof id !== 'string' || id.length > DATA_LIMITS.id) return { ok: false, error: 'id is not valid' };
    return { ok: true, id, paged: false, summary, limit: 1, after: null };
  }

  const rawLimit = firstValue(q.limit);
  const rawCursor = firstValue(q.cursor);
  const hasLimit = rawLimit !== undefined && rawLimit !== '';
  const hasCursor = rawCursor !== undefined && rawCursor !== '';
  if (!hasLimit && !hasCursor) return { ok: true, id: null, paged: false, summary, limit: 0, after: null };

  let limit: number = LIST_PAGE.defaultLimit;
  if (hasLimit) {
    if (typeof rawLimit !== 'string' || !/^\d{1,6}$/.test(rawLimit) || Number(rawLimit) < 1) {
      return { ok: false, error: `limit must be a whole number from 1 to ${LIST_PAGE.maxLimit}` };
    }
    limit = Math.min(Number(rawLimit), LIST_PAGE.maxLimit);
  }

  let after: ListCursor | null = null;
  if (hasCursor) {
    after = decodeCursor(rawCursor);
    if (!after) return { ok: false, error: 'cursor is not valid' };
  }
  return { ok: true, id: null, paged: true, summary, limit, after };
}

/** Postgres error code for a unique constraint violation. */
export const PG_UNIQUE_VIOLATION = '23505';

/** Postgres error code for a CHECK constraint, also raised by the per-user row cap trigger (migration 0003). */
export const PG_CHECK_VIOLATION = '23514';

/**
 * Classifies a database refusal from the migration 0003 limits: 'row_limit' for the per-user row cap
 * trigger (ROW_LIMIT_EXCEEDED), 'too_large' for a size CHECK, null for any other error.
 */
export function dbLimitKind(err: unknown): 'row_limit' | 'too_large' | null {
  const e = err as { code?: unknown; message?: unknown } | null;
  if (e?.code !== PG_CHECK_VIOLATION) return null;
  return String(e.message ?? '').includes('ROW_LIMIT_EXCEEDED') ? 'row_limit' : 'too_large';
}

/**
 * True when the database refused a usage record because the account already wrote the daily maximum
 * (migration 0015: error 23514 with the text DAILY_TRACE_LIMIT).
 */
export function isDailyTraceLimit(err: unknown): boolean {
  const e = err as { code?: unknown; message?: unknown } | null;
  return e?.code === PG_CHECK_VIOLATION && String(e.message ?? '').includes('DAILY_TRACE_LIMIT');
}

/**
 * True when a database call ran past its time limit (DB_QUERY_TIMEOUT_MS in db.ts). The driver wraps the failed fetch
 * ("Error connecting to database: TimeoutError ...", with the original as `sourceError`); a timeout while reading the
 * answer arrives unwrapped. Kept here, not in db.ts, because many tests replace db.ts with a mock of getDb only.
 */
export function isDbTimeoutError(err: unknown): boolean {
  const e = err as { name?: unknown; sourceError?: { name?: unknown } } | null;
  return e?.name === 'TimeoutError' || e?.sourceError?.name === 'TimeoutError';
}

/** Seconds a client is asked to wait after a database timeout. */
export const DB_TIMEOUT_RETRY_AFTER_SECONDS = 5;

/**
 * Sends a 500 for a failed database call. The driver's error text (table and column names,
 * constraint details) is logged server-side only and never returned to the client.
 * A database that did not answer in time gets 503 + Retry-After instead (code DATABASE_TIMEOUT): it is a passing
 * condition worth retrying, not a bug. Before the time limit existed such a request hung until Vercel's 504.
 */
export function sendDbFailure(res: VercelResponse, logTag: string, errorTitle: string, err: unknown) {
  if (isDbTimeoutError(err)) {
    console.error(logTag, 'database did not answer in time');
    res.setHeader('Retry-After', String(DB_TIMEOUT_RETRY_AFTER_SECONDS));
    return res.status(503).json({
      error: errorTitle,
      code: 'DATABASE_TIMEOUT',
      message: 'The service is slow to answer right now. Please try again in a few seconds.',
      retryAfterSeconds: DB_TIMEOUT_RETRY_AFTER_SECONDS,
    });
  }
  console.error(logTag, err);
  return res.status(500).json({ error: errorTitle, message: 'Something went wrong on our side. Please try again.' });
}

/**
 * Validates optional text fields: absent, null or '' is fine; anything else must be a string
 * no longer than its limit. Returns the first error message, or null when all fields are valid.
 */
export function firstFieldError(checks: Array<[value: unknown, max: number, label: string]>): string | null {
  for (const [value, max, label] of checks) {
    if (value === undefined || value === null || value === '') continue;
    if (typeof value !== 'string') return `${label} must be a string`;
    if (value.length > max) return `${label} must be at most ${max} characters`;
  }
  return null;
}

const BIRTH_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * True for a real calendar date written YYYY-MM-DD (the format the onboarding wizard sends), from 1900-01-01 up to
 * tomorrow. "Tomorrow" instead of "today" so a user whose local date is ahead of UTC is not refused.
 * Rejects 2000-02-30, 2001-02-29, 2000-13-01, "1/2/2000", and dates in the future.
 */
export function isValidBirthDate(value: string, now: Date = new Date()): boolean {
  const m = BIRTH_DATE_RE.exec(value);
  if (!m) return false;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (year < 1900) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return false;
  const tomorrow = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return date.getTime() <= tomorrow;
}

/** Control characters (including NUL, which Postgres text cannot hold) do not belong in a short typed answer. */
export function hasControlChars(value: string): boolean {
  return Array.from(value).some((ch) => {
    const code = ch.charCodeAt(0);
    return code < 0x20 || code === 0x7f;
  });
}

const PG_UNDEFINED_COLUMN = '42703';
const PG_INSUFFICIENT_PRIVILEGE = '42501';

/**
 * True when a query failed because a column does not exist (migration 0018 not applied yet) or the app role has no
 * right on it (db/roles.sql not run again). Lets the profile route keep working during a deploy that is ahead of the
 * database, instead of failing every profile request.
 */
export function isMissingColumnError(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return code === PG_UNDEFINED_COLUMN || code === PG_INSUFFICIENT_PRIVILEGE;
}

/** Cuts a display-only string (title, snippet, label) to `max` characters; non-strings become ''. */
export function clampText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

/** Whole number clamped to [0, max]; anything unparsable becomes 0. */
export function clampCount(value: unknown, max: number): number {
  const n = typeof value === 'number' ? value : parseInt(String(value ?? '0'), 10);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(Math.round(n), max);
}

/**
 * True for links a browser would run or load as code when used as an href
 * (`javascript:`, `data:`, `vbscript:`, `file:`), including obfuscated forms like `java\tscript:`.
 */
export function isUnsafeLink(value: string): boolean {
  // Browsers ignore control characters and spaces inside a scheme, so drop them before comparing
  const normalized = Array.from(value)
    .filter((ch) => ch.charCodeAt(0) > 0x20)
    .join('')
    .toLowerCase();
  return /^(javascript|data|vbscript|file):/.test(normalized);
}
