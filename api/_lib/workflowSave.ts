import type { VercelResponse } from '@vercel/node';
import { isDbTimestamp, serverRowId } from './dataHttp.js';

/**
 * Saving a workflow without losing somebody's newer edit (db/PAGING.md, "Saving without losing someone's edit").
 * Every read and save answers `baseUpdatedAt`: the exact time of the row as database text. The client sends it back
 * unchanged with the next save, and the row is only changed when it is still that version. It has its own name because
 * older clients read `updatedAt` as a date: text without a time zone there would show the wrong hour.
 */
type Sql = (strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;

export interface TreeRow {
  id: string;
  title: string;
  nodes: string;
  edges: string;
  version_ts: string;
}

/** The two time fields of an answer, from the database text ("2026-12-26 05:00:00.123456", UTC). */
export function versionFields(ts: unknown): { updatedAt?: string; baseUpdatedAt?: string } {
  if (!isDbTimestamp(ts)) return {};
  const [seconds, fraction = ''] = ts.replace(' ', 'T').split('.');
  return { updatedAt: `${seconds}.${fraction.slice(0, 3).padEnd(3, '0')}Z`, baseUpdatedAt: ts };
}

/** `baseUpdatedAt` of a request: null when it was not sent (older clients), false when it is not one of ours. */
export function readBase(value: unknown): string | null | false {
  if (value === undefined || value === null) return null;
  return isDbTimestamp(value) ? value : false;
}

export function sendInvalidBase(res: VercelResponse) {
  return res.status(400).json({ error: 'baseUpdatedAt must be sent back exactly as it was received, together with the id', code: 'INVALID_BASE' });
}
/** invalid_datetime_format, datetime_field_overflow: the right shape, but no real date (30 February) */
export const isInvalidDate = (err: unknown): boolean => ['22007', '22008'].includes(String((err as { code?: unknown } | null)?.code));

/** tree_read. `id` may be the client's own name of the workflow or the server's id. */
export async function readTree(sql: Sql, userId: string, id: string): Promise<TreeRow | undefined> {
  const rows = (await sql`
    SELECT id, title, nodes, edges, to_char(updated_at, 'YYYY-MM-DD HH24:MI:SS.US') AS version_ts
    FROM "BranchingTree" WHERE id IN (${id}, ${serverRowId(userId, id)}) AND user_id = ${userId}
  `) as TreeRow[];
  return rows[0];
}

/**
 * tree_save. With `base` it changes the row only while it is still that version; without it the last save wins, as
 * before. The time always moves forward, so two saves never carry the same text. No row = not changed.
 */
export async function saveTree(
  sql: Sql,
  userId: string,
  id: string,
  content: { title: string; nodes: string; edges: string },
  base: string | null
): Promise<{ id: string; version_ts: string } | undefined> {
  const rows = (await sql`
    UPDATE "BranchingTree" SET title = ${content.title}, nodes = ${content.nodes}, edges = ${content.edges},
      updated_at = GREATEST(now()::timestamp, updated_at + interval '1 millisecond')
    WHERE id IN (${id}, ${serverRowId(userId, id)}) AND user_id = ${userId}
      AND (${base}::text IS NULL OR updated_at = ${base}::timestamp)
    RETURNING id, to_char(updated_at, 'YYYY-MM-DD HH24:MI:SS.US') AS version_ts
  `) as Array<{ id: string; version_ts: string }>;
  return rows[0];
}

/** Why saveTree() with a base changed nothing: somebody saved a newer version, or deleted the workflow. Always a 409. */
export async function sendSaveConflict(res: VercelResponse, sql: Sql, userId: string, id: string) {
  const current = await readTree(sql, userId, id);
  if (!current) {
    return res.status(409).json({ error: 'Workflow was deleted', code: 'WORKFLOW_DELETED', message: 'This workflow was deleted on another device. Nothing was saved.' });
  }
  return res.status(409).json({
    error: 'Workflow was changed',
    code: 'WORKFLOW_CHANGED',
    message: 'This workflow was changed on another device or tab. Nothing was overwritten.',
    id: current.id,
    ...versionFields(current.version_ts),
  });
}
