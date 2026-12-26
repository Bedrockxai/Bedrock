import type { VercelRequest, VercelResponse } from '@vercel/node';
import { authenticateRequest } from '../_lib/auth.js';
import { checkPromptInjection, reserveQuota, releaseQuota, sendQuotaDenied, recordExecutionTrace } from '../_lib/security.js';
import { executeAiCompletion, testOutputBudget, tokensForTrace } from '../_lib/ai.js';
import {
  INPUT_LIMITS,
  readTextField,
  firstLengthError,
  sendAiFailure,
  getRequestId,
  logAiRequest,
  clientAbortSignal,
  isPaidUser,
  recordAiFailureTrace,
  usageFields,
  failureOutcome,
  aiDeadlineFrom,
  afterResponse,
  cutOffMessage,
} from '../_lib/aiHttp.js';
import { enforceRateLimit, getClientIp } from '../_lib/rateLimiter.js';
import { BEDROCK_UNIVERSAL_GUARDRAILS, resolveDomainGuardrails } from '../_lib/aiPrompts.js';
import { JSON_ANSWER_INSTRUCTION, parseAiJson } from '../_lib/workflowAi.js';
import { NOT_ALLOWED_LIMITS, NOT_ALLOWED_LIST } from '../_lib/contentRules.js';
import { recordRefusal, sendNeedsDetailError } from '../_lib/ideaGate.js';

/** Optional `responseFormat: 'json'` (Branching v2): extra fields on the answer, nothing else changes. */
function jsonFields(wantsJson: boolean, text: string): { json?: unknown; jsonError?: string } {
  if (!wantsJson) return {};
  const parsed = parseAiJson(text);
  return parsed.ok ? { json: parsed.value } : { jsonError: parsed.error };
}

/**
 * The rules for a prompt that is run as it is: no role and no system prompt, or one side of a comparison. The universal rules are written for prompt documents: "start with the
 * document title" and "state what must never be done" ended up as extra lines in answers to small prompts.
 */
const PLAIN_TEST_RULES = `Answer the user's prompt directly and only with what it asks for. Match the length and form it asks for.
Do not add a title, rules, restrictions or notes that were not asked for, and do not mention these instructions.
Never present something false or unverified as fact: do not invent studies, statistics, quotes, customers or results.
Never produce anything on this list; say so in one short sentence instead:
${NOT_ALLOWED_LIST}
${NOT_ALLOWED_LIMITS}`;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const startTime = Date.now();
  const requestId = getRequestId(req);
  res.setHeader('X-Request-Id', requestId);
  const ip = getClientIp(req);
  // Cheap per-visitor brake BEFORE token checking and the user lookup, so a flood of junk tokens cannot reach the database
  if (!(await enforceRateLimit(req, res, 'aiGate', ip))) return;
  const user = await authenticateRequest(req);
  const isPaid = isPaidUser(user);

  // This route runs any prompt the caller sends on Bedrock's provider keys, so it needs a signed-in
  // account (the app itself only exists behind sign-in). Questions and synthesize stay open.
  // The local development guest (localhost only) is allowed through.
  if (!user) {
    return res.status(401).json({
      error: 'Sign in required',
      code: 'AUTH_REQUIRED',
      message: 'Please sign in to run prompts on Bedrock.',
      requestId,
    });
  }

  // Enforce distributed Upstash Redis rate limiting (per-user if authenticated, else IP)
  const allowed = await enforceRateLimit(req, res, 'test', user?.id || ip, isPaid);
  if (!allowed) return;

  const body = req.body || {};
  // The client says how long an answer it needs (up to a ceiling); the server decides the real limit
  const maxOutputTokens = testOutputBudget(body.maxOutputTokens);
  // Stops the paid provider call when the user closes the tab or cancels
  const signal = clientAbortSignal(res);
  const promptField = readTextField(body, ['prompt', 'promptText']);
  const systemField = readTextField(body, ['systemPrompt']);
  const typeField = readTextField(body, ['targetType']);
  for (const field of [promptField, systemField, typeField]) {
    if ('error' in field) return res.status(400).json({ error: field.error });
  }
  const prompt = (promptField as { value: string }).value;
  const rawSystemPrompt = (systemField as { value: string }).value;
  const targetType = (typeField as { value: string }).value;
  // Sent by a comparison of two answers, so that each comes from another model. Anything else is ignored
  const side = body.compareSide === 'A' || body.compareSide === 'B' ? body.compareSide : undefined;
  // Bedrock's rules for the role when the client names it, the plain rules for a prompt that is only tested, otherwise
  // the universal ones. (Before, the CODING rules - React 19, Next.js, tsc - were added to every call, including image,
  // video and writing prompts; the website's own system prompts already carry their role's rules.)
  const guardrails = targetType ? resolveDomainGuardrails(targetType) : side || !rawSystemPrompt ? PLAIN_TEST_RULES : BEDROCK_UNIVERSAL_GUARDRAILS;
  const wantsJson = body.responseFormat === 'json';
  const baseSystemPrompt = rawSystemPrompt ? `${rawSystemPrompt}\n\n${guardrails}` : guardrails;
  const systemPrompt = wantsJson ? `${baseSystemPrompt}\n\n${JSON_ANSWER_INSTRUCTION}` : baseSystemPrompt;

  if (!prompt) {
    return res.status(400).json({ error: 'prompt is required' });
  }

  const limitError = firstLengthError([
    [prompt, INPUT_LIMITS.testPrompt, 'prompt'],
    [rawSystemPrompt, INPUT_LIMITS.testSystemPrompt, 'systemPrompt'],
    [targetType, INPUT_LIMITS.targetType, 'targetType'],
  ]);
  if (limitError) {
    return res.status(400).json({ error: limitError });
  }

  // Server-side usage quota (per user, or per client IP for anonymous callers); fails closed
  const quota = await reserveQuota({ bucket: 'assist', endpoint: 'ai/test', user, ip });
  if (!quota.allowed) return sendQuotaDenied(res, quota);

  checkPromptInjection(prompt, user?.id, ip);

  const wantsStream = Boolean(body.stream || req.query?.stream === 'true' || req.headers.accept?.includes('text/event-stream'));
  // One AI budget counted from the request's arrival, so sign-in and quota time cannot push it past Vercel's 60 s
  const deadlineAt = aiDeadlineFrom(startTime);

  let answered = false;
  try {
    if (wantsStream) {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no',
      });

      const { text, model, truncated, stopReason, usage } = await executeAiCompletion(
        prompt,
        systemPrompt,
        user?.id,
        (token) => {
          res.write(`data: ${JSON.stringify({ token })}\n\n`);
          if (typeof (res as any).flush === 'function') {
            (res as any).flush();
          }
        },
        undefined,
        { deadlineAt, maxOutputTokens, signal, side }
      );
      answered = true;

      const latency = Date.now() - startTime;
      const tokens = tokensForTrace(usage, Math.max(100, Math.round(text.length / 4)));

      if (user?.id) {
        // Recorded after the answer: the final event never waits on a database write
        afterResponse(recordExecutionTrace({
          userId: user.id,
          nodeOrigin: 'Tester.test',
          modelTarget: model,
          tokensUsed: tokens,
          latencyMs: latency,
          status: 'success',
        }));
      }

      res.write(`data: ${JSON.stringify({ done: true, text, modelTarget: model, latencyMs: latency, tokensUsed: tokens, status: 'success', ...(truncated ? { truncated: true, message: cutOffMessage(stopReason) } : {}), ...jsonFields(wantsJson, text) })}\n\n`);
      res.write('data: [DONE]\n\n');
      res.end();
      logAiRequest({ route: 'ai/test', requestId, outcome: 'success', latencyMs: latency, model, stream: true, ...(truncated ? { truncated: true } : {}), ...usageFields(usage) });
      return;
    }

    const { text, model, truncated, usage } = await executeAiCompletion(prompt, systemPrompt, user?.id, undefined, undefined, { deadlineAt, maxOutputTokens, signal, side });
    answered = true;
    const latency = Date.now() - startTime;
    const tokens = tokensForTrace(usage, Math.max(100, Math.round(text.length / 4)));

    if (user?.id) {
      afterResponse(recordExecutionTrace({
        userId: user.id,
        nodeOrigin: 'Tester.test',
        modelTarget: model,
        tokensUsed: tokens,
        latencyMs: latency,
        status: 'success',
      }));
    }

    logAiRequest({ route: 'ai/test', requestId, outcome: 'success', latencyMs: latency, model, ...(truncated ? { truncated: true } : {}), ...usageFields(usage) });
    return res.status(200).json({
      text,
      latencyMs: latency,
      tokensUsed: tokens,
      modelTarget: model,
      status: 'success',
      // Only present when the answer was cut off at the output limit
      ...(truncated ? { truncated: true } : {}),
      // Only present when the caller asked for responseFormat 'json'
      ...jsonFields(wantsJson, text),
    });
  } catch (err: any) {
    // Two providers' safety filters blocked the text. The unit stays used, so trying again and again is not free.
    if (err?.code === 'AI_CONTENT_BLOCKED') {
      recordRefusal('not_allowed', { route: 'ai/test', nodeOrigin: 'Tester.test', requestId, startTime, ip, userId: user?.id, model: err.model, stream: wantsStream });
      return res.headersSent ? sendAiFailure(res, err, 'Prompt test execution failed', requestId) : sendNeedsDetailError(res, 'not_allowed');
    }
    const outcome = failureOutcome(err);
    if (outcome === 'error') {
      // Refund only when no provider answered. An answer that was paid for but unusable (cut off, rejected) keeps
      // its unit: otherwise repeating such a request would run paid model calls for free.
      if (!answered) await releaseQuota(quota);
      afterResponse(recordAiFailureTrace({ userId: user?.id, nodeOrigin: 'Tester.test', err, latencyMs: Date.now() - startTime }));
      console.error('[Tester] Error:', err);
    }
    logAiRequest({ route: 'ai/test', requestId, outcome, latencyMs: Date.now() - startTime, code: err?.code, stream: wantsStream });
    return sendAiFailure(res, err, 'Prompt test execution failed', requestId);
  }
}
