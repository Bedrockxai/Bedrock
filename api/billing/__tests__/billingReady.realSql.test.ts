import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadPglite, migrateUp, readDbFile, rows, runSql, seedUsers } from '../../../tests/db/helper.js';

// Paying while the database may read the end date of a plan but not change it (OPEN-0118): real SQL on Postgres
// (PGlite) as the limited app role. Only sign-in, the rate limiter, Redis and Razorpay are faked.
const h = vi.hoisted(() => ({ db: null as any, ordersCreate: vi.fn() }));
vi.mock('@neondatabase/serverless', () => ({
  neon: () => async (strings: TemplateStringsArray, ...values: unknown[]) =>
    (await h.db.query(strings.reduce((t, s, i) => t + (i ? `$${i}` : '') + s, ''), values)).rows,
}));
vi.mock('../../_lib/auth.js', () => ({ authenticateRequest: async () => ({ id: 'ua', email: 'a@x.test', name: 'a', role: 'r', plan: 'Free Plan', subscriptionTier: 'free', isGuest: false }) }));
vi.mock('../../_lib/rateLimiter.js', () => ({ enforceRateLimit: async () => true, getClientIp: () => '203.0.113.9', getRedisClient: () => null }));
vi.mock('razorpay', () => ({ default: class { orders = { create: h.ordersCreate }; } }));

import createOrder from '../create-order.js';
import billing from '../verify-payment.js';

const PGlite = await loadPglite();
const SECRET = crypto.randomBytes(18).toString('base64url');
const ORDER = 'order_Ready00000001';

const answer = () => {
  const r: any = { statusCode: 200, setHeader: () => r };
  r.status = (code: number) => ((r.statusCode = code), r);
  r.json = (value: unknown) => ((r.body = value), r);
  return r;
};
async function health() {
  vi.resetModules(); // without the 10 second cache
  const r = answer();
  await (await import('../../health.js')).default({ method: 'GET', query: {}, headers: {} } as any, r);
  return [r.statusCode, r.body.schema.status, r.body.billing.status, r.body.branching.status];
}
const order = async () => {
  const r = answer();
  await createOrder({ method: 'POST', body: { tier: 'pro' }, query: {}, headers: {} } as any, r);
  return [r.statusCode, r.body.code];
};
async function webhook() {
  const raw = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_Ready00000001', order_id: ORDER, amount: 170_000, currency: 'INR' } } } });
  const req: any = new EventEmitter();
  Object.assign(req, { method: 'POST', query: { action: 'webhook' }, headers: { 'x-razorpay-signature': crypto.createHmac('sha256', SECRET).update(raw).digest('hex') } });
  req[Symbol.asyncIterator] = async function* () { yield Buffer.from(raw); };
  const r = answer();
  const done = billing(req, r);
  setImmediate(() => { req.emit('data', Buffer.from(raw)); req.emit('end'); });
  await done;
  return r.statusCode;
}
const asOwner = async <T>(run: () => Promise<T>): Promise<T> => {
  await h.db.query('RESET ROLE');
  try { return await run(); } finally { await h.db.query('SET ROLE bedrock_app'); }
};
const stored = () => asOwner(async () => ({
  order: (await rows(h.db, 'SELECT status FROM "PaymentRecord"')).map((r) => r.status),
  user: (await rows(h.db, `SELECT subscription_tier AS tier, plan_expires_at IS NOT NULL AS ends FROM "User" WHERE id = 'ua'`))[0],
}));

describe.skipIf(!PGlite)('a database that is not ready for payments', () => {
  beforeAll(async () => {
    vi.stubEnv('DATABASE_URL', 'postgres://pglite-in-memory');
    vi.stubEnv('RAZORPAY_KEY_ID', 'rzp_test_fake');
    vi.stubEnv('RAZORPAY_KEY_SECRET', SECRET);
    vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', SECRET);
    h.db = new PGlite();
    const applied = new Set<string>();
    await h.db.query('CREATE ROLE bedrock_app NOLOGIN');
    await migrateUp(h.db, applied, '0020');
    await runSql(h.db, readDbFile('roles.sql'));
    await seedUsers(h.db);
    await h.db.query('SET ROLE bedrock_app');
  }, 60_000);
  beforeEach(() => {
    h.ordersCreate.mockReset().mockResolvedValue({ id: ORDER });
    for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {});
  });
  afterAll(async () => {
    await h.db?.close();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('ready, although Branching (0021) is not there yet: health is ok, an order is created', async () => {
    expect(await health()).toEqual([200, 'ok', 'ready', 'not_ready']);
    expect(await order()).toEqual([200, undefined]);
    expect((await stored()).order).toEqual(['created']);
  });

  it('the end date can be read but not changed: health 503, no order, Razorpay is not called', async () => {
    await asOwner(() => h.db.query('REVOKE UPDATE (plan_expires_at) ON "User" FROM bedrock_app'));
    // The older check of the columns still says "ok": it only reads
    expect(await health()).toEqual([503, 'ok', 'not_ready', 'not_ready']);
    expect(await order()).toEqual([503, 'BILLING_UNAVAILABLE']);
    expect(h.ordersCreate).not.toHaveBeenCalled();
  });

  it('a payment that arrives then is not marked as paid: the webhook answers 500, and the next try works', async () => {
    expect(await webhook()).toBe(500);
    expect(await stored()).toEqual({ order: ['created'], user: { tier: 'free', ends: false } });
    await asOwner(() => runSql(h.db, readDbFile('roles.sql')));
    expect(await webhook()).toBe(200);
    expect(await stored()).toEqual({ order: ['captured'], user: { tier: 'pro', ends: true } });
  });
});
