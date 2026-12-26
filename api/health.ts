import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getDb } from './_lib/db.js';
import { getRedisClient, enforceRateLimit } from './_lib/rateLimiter.js';
import { billingReady } from './_lib/billing.js';

/** A result is reused for this long per server instance, so a burst of checks costs one DB + Redis probe. */
const HEALTH_CACHE_MS = 10_000;

interface HealthBody {
  status: 'ok' | 'degraded';
  timestamp: string;
  database: { status: 'connected' | 'error' };
  /**
   * Whether the database has every column the billing and plan code needs (latest migration + db/roles.sql grants).
   * 'outdated' makes the check answer 503, so a monitor alerts on a deploy that ran ahead of its migration.
   */
  schema: { status: 'ok' | 'outdated' | 'unknown' };
  /** Whether a payment could be stored with its end date. 'not_ready' answers 503; create-order refuses orders then. */
  billing: { status: 'ready' | 'not_ready' };
  /** Versions, run history and share links (migration 0021). Only reported: billing and saving work without them. */
  branching: { status: 'ready' | 'not_ready' };
  redis: { status: 'connected' | 'error' | 'unconfigured' };
  /** First 7 characters of the deployed commit (Vercel sets it): tells you which version is live. Absent locally. */
  version?: string;
}

let cached: { at: number; body: HealthBody } | null = null;

/** Missing column (42703), missing table (42P01) or no right to read it (42501): the database is behind the code. */
const OUTDATED_SCHEMA_CODES = new Set(['42703', '42P01', '42501']);

/**
 * Reads ZERO rows from the newest columns the code depends on. Postgres still checks that each column exists and that
 * the app role may read it, so this fails exactly when a migration (here up to 0020) or db/roles.sql was not applied
 * where this code runs. Update the column list when a migration adds a column the API needs.
 */
async function checkSchema(sql: ReturnType<typeof getDb>): Promise<HealthBody['schema']['status']> {
  try {
    await sql`
      SELECT u.plan_expires_at, u.subscription_tier, u.birth_date, u.referral_source,
             p.order_id, p.payment_id, p.status, p.amount, p.currency, p.tier, p.user_id
      FROM "User" u, "PaymentRecord" p LIMIT 0
    `;
    return 'ok';
  } catch (err: any) {
    if (OUTDATED_SCHEMA_CODES.has(String(err?.code))) {
      console.error(`[BILLING_ALERT] ${JSON.stringify({ alert: 'SCHEMA_OUTDATED', dbCode: String(err?.code), action: 'run node db/migrate.mjs up, then roles' })}`);
      return 'outdated';
    }
    console.error('[Health] Schema check failed:', err?.code || err?.message || err);
    return 'unknown';
  }
}

/** db/PAGING.md `branching_ready`. Never an alert and never a 503. */
async function branchingReady(sql: ReturnType<typeof getDb>): Promise<boolean> {
  try {
    const rows = (await sql`
      SELECT COALESCE(has_table_privilege(current_user, to_regclass('public."WorkflowVersion"'), 'INSERT'), false)
         AND COALESCE(has_table_privilege(current_user, to_regclass('public."WorkflowRun"'), 'INSERT'), false)
         AND COALESCE(has_table_privilege(current_user, to_regclass('public."WorkflowShare"'), 'INSERT'), false) AS ready
    `) as Array<{ ready: unknown }>;
    return rows[0]?.ready === true;
  } catch (err: any) {
    console.warn('[Health] Branching check failed:', err?.code || 'unknown');
    return false;
  }
}

/**
 * 503 when degraded: uptime monitors (UptimeRobot, Vercel checks) look at the HTTP status, not the body, so a 200
 * with "degraded" inside never raised an alert when the database was down.
 */
const httpStatusFor = (body: HealthBody) => (body.status === 'ok' ? 200 : 503);

const MAX_REPORT_BYTES = 16 * 1024;
const MAX_REPORTS_PER_REQUEST = 5;

/** A URL reduced to origin + path: query strings and fragments can hold sign-in tokens (Clerk handshake), never logged. */
function safeUrl(raw: unknown): string {
  if (typeof raw !== 'string' || !raw) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(raw)) return raw.slice(0, 40); // "inline", "eval", "self", "data", ...
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' || u.protocol === 'https:' ? `${u.origin}${u.pathname}`.slice(0, 200) : `${u.protocol}`;
  } catch {
    return 'unparsable';
  }
}

function readReportBody(req: VercelRequest): unknown {
  let body: unknown;
  try {
    body = req.body; // @vercel/node parses lazily and throws on invalid JSON
  } catch {
    return null;
  }
  if (Buffer.isBuffer(body)) body = body.toString('utf8');
  if (typeof body === 'string') {
    if (body.length > MAX_REPORT_BYTES) return null;
    try {
      return JSON.parse(body);
    } catch {
      return null;
    }
  }
  return body && typeof body === 'object' && JSON.stringify(body).length <= MAX_REPORT_BYTES ? body : null;
}

/**
 * Content-Security-Policy violation reports from visitors' browsers (legacy "report-uri" and Reporting API "report-to").
 * Written to the server log only (Vercel > Logs, search "[CSP]"): no database write, so a flood of fake reports costs
 * nothing but log lines, and it is rate limited like the health check. Only the directive, the blocked origin/path and
 * the page path are kept.
 */
async function handleCspReport(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!(await enforceRateLimit(req, res, 'health'))) return;

  const parsed = readReportBody(req);
  const items: any[] = Array.isArray(parsed)
    ? parsed.filter((r) => r && typeof r === 'object' && r.type === 'csp-violation').map((r) => r.body || {})
    : parsed && typeof parsed === 'object' && (parsed as any)['csp-report']
      ? [(parsed as any)['csp-report']]
      : [];

  for (const r of items.slice(0, MAX_REPORTS_PER_REQUEST)) {
    if (!r || typeof r !== 'object') continue;
    const directive = String(r.effectiveDirective || r['effective-directive'] || r['violated-directive'] || '').split(' ')[0].slice(0, 40);
    console.warn(
      '[CSP] ' +
        JSON.stringify({
          directive,
          blocked: safeUrl(r.blockedURL ?? r['blocked-uri']),
          page: safeUrl(r.documentURL ?? r['document-uri']).replace(/^https?:\/\/[^/]+/, ''),
          source: safeUrl(r.sourceFile ?? r['source-file']),
          line: Number(r.lineNumber ?? r['line-number']) || undefined,
          mode: String(r.disposition || '').slice(0, 10) || undefined,
        })
    );
  }
  res.setHeader('Cache-Control', 'no-store');
  return res.status(204).end();
}

/**
 * Public liveness check. It reports only whether the database and Redis respond: no error text,
 * provider configuration or circuit-breaker state, since anyone can call it.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  // POST /api/csp-report (rewritten here in vercel.json: no extra function, Hobby plan cap of 12)
  if (req.query?.action === 'csp-report') {
    return handleCspReport(req, res);
  }
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // Rate limit health checks to prevent denial of service
  const allowed = await enforceRateLimit(req, res, 'health');
  if (!allowed) return;

  if (cached && Date.now() - cached.at < HEALTH_CACHE_MS) {
    return res.status(httpStatusFor(cached.body)).json(cached.body);
  }

  const commit = (process.env.VERCEL_GIT_COMMIT_SHA || '').replace(/[^0-9a-f]/gi, '').slice(0, 7);

  let dbStatus: HealthBody['database']['status'] = 'error';
  let schemaStatus: HealthBody['schema']['status'] = 'unknown';
  let billing = false;
  let branching = false;
  try {
    const sql = getDb();
    const result = (await sql`SELECT 1 as alive`) as any[];
    if (Array.isArray(result) && result.length > 0) {
      dbStatus = 'connected';
      [schemaStatus, billing, branching] = await Promise.all([checkSchema(sql), billingReady(sql), branchingReady(sql)]);
    }
  } catch (err: any) {
    console.error('[Health] Database check failed:', err);
  }

  let redisStatus: HealthBody['redis']['status'] = 'unconfigured';
  const redis = getRedisClient();
  if (redis) {
    redisStatus = 'error';
    try {
      const pong = await redis.ping();
      if (pong) {
        redisStatus = 'connected';
      }
    } catch (rErr: any) {
      console.error('[Health] Redis check failed:', rErr);
    }
  }

  const body: HealthBody = {
    // A configured Redis that fails stops every API route (rateLimiter.ts refuses instead of guessing), so it counts
    // as degraded too. Redis left out on purpose (local development) does not.
    status: dbStatus === 'connected' && schemaStatus === 'ok' && billing && redisStatus !== 'error' ? 'ok' : 'degraded',
    timestamp: new Date().toISOString(),
    database: { status: dbStatus },
    schema: { status: schemaStatus },
    billing: { status: billing ? 'ready' : 'not_ready' },
    branching: { status: branching ? 'ready' : 'not_ready' },
    redis: { status: redisStatus },
    ...(commit ? { version: commit } : {}),
  };
  cached = { at: Date.now(), body };
  return res.status(httpStatusFor(body)).json(body);
}
