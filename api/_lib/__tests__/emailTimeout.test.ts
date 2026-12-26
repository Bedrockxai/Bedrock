import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Nobody may get the same email twice because Resend was slow (OPEN-0117). Resend, Gmail and Clerk are faked.
const h = vi.hoisted(() => ({ resend: vi.fn(), gmail: vi.fn(), transport: vi.fn() }));
vi.mock('resend', () => ({ Resend: class { emails = { send: h.resend }; } }));
vi.mock('nodemailer', () => ({ default: { createTransport: (options: unknown) => (h.transport(options), { sendMail: h.gmail }) } }));
vi.mock('../auth.js', () => ({ authenticateRequest: async () => ({ id: 'ua' }), isAllowedAppOrigin: () => true }));
vi.mock('../rateLimiter.js', () => ({ enforceRateLimit: async () => true, getClientIp: () => '203.0.113.7' }));
vi.mock('../db.js', () => ({ logSecurityEvent: async () => undefined }));
vi.mock('../clerkUser.js', () => ({ sessionSubject: () => 'ua', fetchClerkIdentity: async () => ({ ok: true, identity: { email: 'a@x.test', name: 'A' } }) }));

import sendEmail from '../../auth/send-email.js';
import { EMAIL_TIMEOUT_MS, sendBedrockEmail } from '../email.js';

const mail = { to: 'a@x.test', subject: 's', html: '<p>x</p>' };
async function route() {
  const r: any = { statusCode: 200, setHeader: () => r };
  r.status = (code: number) => ((r.statusCode = code), r);
  r.json = (value: unknown) => ((r.body = value), r);
  await sendEmail({ method: 'POST', body: { type: 'signin', email: 'a@x.test' }, headers: {} } as any, r);
  return r;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv('RESEND_API_KEY', 'fake');
  vi.stubEnv('GMAIL_APP_PASSWORD', 'fake');
  h.resend.mockReset().mockResolvedValue({ data: { id: 'm1' }, error: null });
  h.gmail.mockReset().mockResolvedValue({ messageId: 'g1' });
  for (const m of ['warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('Resend does not answer', () => {
  it('stops waiting, and Gmail does not send a second copy', async () => {
    h.resend.mockReturnValue(new Promise(() => {}));
    const pending = sendBedrockEmail(mail);
    await vi.advanceTimersByTimeAsync(EMAIL_TIMEOUT_MS + 1);
    expect(await pending).toMatchObject({ success: false, uncertain: true });
    expect(h.gmail).not.toHaveBeenCalled();
  });

  it('a failure that comes after the limit is no unhandled error', async () => {
    h.resend.mockReturnValue(new Promise((_, reject) => setTimeout(() => reject(new Error('late')), EMAIL_TIMEOUT_MS + 5_000)));
    const pending = sendBedrockEmail(mail);
    await vi.advanceTimersByTimeAsync(EMAIL_TIMEOUT_MS + 6_000);
    expect((await pending).uncertain).toBe(true);
    expect(h.gmail).not.toHaveBeenCalled();
  });

  it('the route answers 202, so the website does not ask for another one', async () => {
    h.resend.mockReturnValue(new Promise(() => {}));
    const pending = route();
    await vi.advanceTimersByTimeAsync(EMAIL_TIMEOUT_MS + 1);
    const r = await pending;
    expect([r.statusCode, r.body.pending]).toEqual([202, true]);
  });
});

it('a clear "no" from Resend still goes to Gmail, which has time limits too', async () => {
  for (const answer of [async () => ({ data: null, error: { message: 'domain not verified' } }), async () => { throw new Error('refused'); }]) {
    h.resend.mockImplementation(answer);
    expect(await sendBedrockEmail(mail)).toMatchObject({ success: true, provider: 'gmail' });
  }
  expect(h.gmail).toHaveBeenCalledTimes(2);
  expect(h.transport).toHaveBeenCalledWith(expect.objectContaining({ connectionTimeout: EMAIL_TIMEOUT_MS, socketTimeout: EMAIL_TIMEOUT_MS }));
});

it('a normal answer is as before, and leaves no timer behind', async () => {
  const r = await route();
  expect([r.statusCode, r.body]).toEqual([200, { success: true, messageId: 'm1', provider: 'resend' }]);
  expect(vi.getTimerCount()).toBe(0);
});
