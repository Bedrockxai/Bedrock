import type { VercelResponse } from '@vercel/node';
import { getDb } from './db.js';
import { newRowId, sendDbFailure } from './dataHttp.js';

/** Why a document was not good. A fixed list on purpose: free text would be personal text to protect and delete. */
export const RATING_REASONS = ['ignored_my_answer', 'too_generic', 'too_long', 'too_short', 'wrong_facts', 'not_what_i_meant'] as const;
const MAX_REASONS = 3;
/** The ids the server gives out as `generationId` */
const GENERATION_ID = /^TRC-[A-Za-z0-9-]{1,90}$/;

/** Table, columns or rights are missing: migration 0022 (or `roles` after it) has not run on this database yet. */
const NOT_READY = new Set(['42P01', '42703', '42501']);
/** RATING_TRACE_NOT_FOUND, raised by the database itself */
const PG_FOREIGN_KEY_VIOLATION = '23503';

function readRating(body: unknown): { error: string } | { generationId: string; rating: 'up' | 'down'; reasons: string[] } {
  const { generationId, rating, reasons = [] } = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  if (typeof generationId !== 'string' || !GENERATION_ID.test(generationId)) return { error: 'generationId is not valid' };
  if (rating !== 'up' && rating !== 'down') return { error: 'rating must be "up" or "down"' };
  if (!Array.isArray(reasons) || reasons.length > MAX_REASONS || !reasons.every((r) => (RATING_REASONS as readonly unknown[]).includes(r)) || new Set(reasons).size !== reasons.length) {
    return { error: `reasons must be a list of up to ${MAX_REASONS} different known reasons` };
  }
  if (rating === 'up' && reasons.length > 0) return { error: 'reasons are only possible with "down"' };
  return { generationId, rating, reasons };
}

/**
 * Saves the rating of a signed-in user for a document they generated; a second one replaces the first. Type, length,
 * model and prompt version are copied by the database from the server's own usage record, never taken from the client.
 */
export async function saveRating(body: unknown, userId: string, res: VercelResponse) {
  const input = readRating(body);
  if ('error' in input) return res.status(400).json({ error: input.error, code: 'INVALID_RATING' });

  // The same answer for an unknown document and for one of somebody else
  const notFound = () => res.status(404).json({ error: 'Document not found', code: 'GENERATION_NOT_FOUND' });
  try {
    const sql = getDb();
    const rows = (await sql`
      INSERT INTO "PromptRating"(id, user_id, trace_id, rating, reasons)
      SELECT ${newRowId()}, t.user_id, t.id, ${input.rating}, ${input.reasons}::text[] FROM "Trace" t
      WHERE t.id = ${input.generationId} AND t.user_id = ${userId} AND t.target_type IS NOT NULL
      ON CONFLICT (user_id, trace_id) DO UPDATE SET rating = EXCLUDED.rating, reasons = EXCLUDED.reasons, updated_at = now()
      RETURNING rating
    `) as unknown[];
    return rows.length > 0 ? res.status(200).json({ ok: true }) : notFound();
  } catch (err) {
    const code = String((err as { code?: unknown } | null)?.code);
    if (code === PG_FOREIGN_KEY_VIOLATION) return notFound();
    if (NOT_READY.has(code)) {
      console.warn('[Rating] Not ready:', code);
      return res.status(503).json({ error: 'Ratings are not available yet', code: 'FEATURE_NOT_READY', message: 'Ratings are not available yet. Please try again later.' });
    }
    return sendDbFailure(res, '[Rating] POST error:', 'Failed to save the rating', err);
  }
}
