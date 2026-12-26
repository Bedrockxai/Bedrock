import type { VercelRequest, VercelResponse } from '@vercel/node';
import { authenticateRequest } from '../_lib/auth.js';
import { sanitizeAndDelimitPrompt, checkPromptInjection, reserveQuota, releaseQuota, sendQuotaDenied, recordExecutionTrace } from '../_lib/security.js';
import { executeAiCompletion, AI_OUTPUT_BUDGET, tokensForTrace, type QuestionOutput, type TokenUsage } from '../_lib/ai.js';
import {
  INPUT_LIMITS,
  readTextField,
  firstLengthError,
  getRequestId,
  logAiRequest,
  clientAbortSignal,
  isPaidUser,
  recordAiFailureTrace,
  usageFields,
  failureOutcome,
  aiDeadlineFrom,
  afterResponse,
} from '../_lib/aiHttp.js';
import { enforceRateLimit, getClientIp } from '../_lib/rateLimiter.js';
import { fallbackQuestionsFor, getUseCaseProfile, suggestProfile, parseQuestionReply, NEUTRAL_QUESTIONS, type AiRefusal, type QuestionReply, type Understanding } from '../_lib/useCaseProfiles.js';
import { ALWAYS_ASK_RULE, FORCED_REQUEST_RULE, UNDERSTANDING_RULE } from '../_lib/questionPrompts.js';
import { checkQuestionQuality } from '../_lib/validation.js';
import { canOverride, needsDetailAnswer, recordRefusal, rejectedIdea, sendNeedsDetailError, type NeedsDetailReason } from '../_lib/ideaGate.js';

/** Fewest questions that make a usable step, and the most that are shown, by how clear the idea already is. */
const QUESTION_COUNT: Record<QuestionReply['clarity'], { min: number; max: number }> = {
  vague: { min: 2, max: 4 },
  partial: { min: 1, max: 3 },
  clear: { min: 0, max: 1 },
};
/** Clients from before responseVersion 2 always show a question step; shorter lists are filled up with built-in ones. */
const OLD_CLIENT_MIN_QUESTIONS = 3;

/**
 * POST { ideaText, targetType, responseVersion?, force? }
 *
 * responseVersion 2 answers 200 with { status: 'questions', clarity, questions, suggestedProfile? } or
 * { status: 'needs_detail', reason, message, examples, canOverride }. `force: true` ("Continue anyway") overrules the
 * AI's "not_a_request" and "off_topic", never the fixed check, "not_allowed" or "needs_support". Older clients get a plain list of 3 to 4 questions, or 422.
 */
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

  // Enforce distributed Upstash Redis rate limiting (per-user if authenticated, else IP)
  const allowed = await enforceRateLimit(req, res, 'questions', user?.id || ip, isPaid);
  if (!allowed) return;

  const body = req.body || {};
  const ideaField = readTextField(body, ['ideaText', 'rawText']);
  const typeField = readTextField(body, ['targetType']);
  if ('error' in ideaField) return res.status(400).json({ error: ideaField.error });
  if ('error' in typeField) return res.status(400).json({ error: typeField.error });
  const ideaText = ideaField.value;
  const targetType = typeField.value || 'coding-agent';

  if (!ideaText) {
    return res.status(400).json({ error: 'ideaText is required' });
  }

  const limitError = firstLengthError([[ideaText, INPUT_LIMITS.idea, 'ideaText'], [targetType, INPUT_LIMITS.targetType, 'targetType']]);
  if (limitError) {
    return res.status(400).json({ error: limitError });
  }

  const isV2 = body.responseVersion === 2;
  const force = body.force === true;
  // db/stats.mjs counts exactly the ".forced" name: how often people overrule the AI's "this is not a request"
  const nodeOrigin = force ? 'Wizard.generateQuestions.forced' : 'Wizard.generateQuestions';
  const profile = getUseCaseProfile(targetType);
  const sendNeedsDetail = (reason: NeedsDetailReason) =>
    isV2 ? res.status(200).json(needsDetailAnswer(reason, profile.id)) : sendNeedsDetailError(res, reason);
  const refuse = (reason: AiRefusal, model?: string, usage?: TokenUsage) => {
    recordRefusal(reason, { route: 'ai/generate-questions', nodeOrigin, requestId, startTime, ip, userId: user?.id, model, usage });
    return sendNeedsDetail(reason);
  };

  // Greetings, "test", keyboard mashing: no AI call and no quota (they did count for the rate limits above)
  const junk = rejectedIdea(ideaText, { route: 'ai/generate-questions', requestId, startTime });
  if (junk) return sendNeedsDetail(junk);

  // Server-side usage quota (per user, or per client IP for anonymous callers); fails closed
  const quota = await reserveQuota({ bucket: 'assist', endpoint: 'ai/generate-questions', user, ip });
  if (!quota.allowed) return sendQuotaDenied(res, quota);

  // Security: Check for prompt injection
  checkPromptInjection(ideaText, user?.id, ip);

  const suggestedProfile = suggestProfile(ideaText, targetType);
  const sendQuestions = (clarity: QuestionReply['clarity'], questions: QuestionOutput[], understanding?: Understanding) =>
    res.status(200).json(isV2 ? { status: 'questions', clarity, questions, ...(understanding ? { understanding } : {}), ...(suggestedProfile ? { suggestedProfile } : {}) } : questions);

  const systemPrompt = [profile.questionPrompt, isV2 ? UNDERSTANDING_RULE : '', force ? FORCED_REQUEST_RULE : '', isV2 ? '' : ALWAYS_ASK_RULE].filter(Boolean).join('\n\n');
  const safePrompt = sanitizeAndDelimitPrompt(`Selected Profile: ${profile.name}\n\nProject Idea: ${ideaText}`);

  // Known once the model has answered, so a failure after that (unusable answer) is stored with its model
  let answeredBy: string | undefined;
  try {
    const { text, model, usage } = await executeAiCompletion(safePrompt, systemPrompt, user?.id, undefined, undefined, {
      // One AI budget counted from the request's arrival, so sign-in and quota time cannot push it past Vercel's 60 s
      deadlineAt: aiDeadlineFrom(startTime),
      maxOutputTokens: AI_OUTPUT_BUDGET.questions,
      signal: clientAbortSignal(res),
    });
    answeredBy = model;

    // One call decides and asks. The answer is checked, never trusted: the user's text may have steered it.
    const reply = parseQuestionReply(text);

    if (reply.intent !== 'request' && !(force && canOverride(reply.intent))) return refuse(reply.intent, model, usage);

    const clarity = force ? 'vague' : reply.clarity;
    const { min, max } = QUESTION_COUNT[clarity];
    let questions: QuestionOutput[] = isV2 ? reply.questions.slice(0, max) : reply.questions;
    // Not enough questions with real text, coding terms in an image/video profile, or chatty filler:
    // the built-in questions are better than a bad set, so this takes the same path as unparsable output
    let problems = checkQuestionQuality(questions, profile.id, ideaText, min);
    if (clarity === 'clear' && problems.length > 0) {
      // For a clear idea no question is better than the general built-in ones
      questions = [];
      problems = [];
    }
    if (problems.length > 0) {
      console.warn(`[GenerateQuestions] Questions rejected (${problems.length}): ${problems.slice(0, 5).join('; ')}`);
      throw Object.assign(new Error(`Questions failed the quality check (${problems.length} problems)`), { code: 'QUESTIONS_UNUSABLE' });
    }
    if (!isV2 && questions.length < OLD_CLIENT_MIN_QUESTIONS) {
      questions = [...questions, ...fallbackQuestionsFor(ideaText, profile)].slice(0, OLD_CLIENT_MIN_QUESTIONS);
    }

    if (user?.id) {
      // Recorded after the answer: the response never waits on a database write
      afterResponse(recordExecutionTrace({
        userId: user.id,
        nodeOrigin,
        modelTarget: model,
        tokensUsed: tokensForTrace(usage, 400),
        latencyMs: Date.now() - startTime,
        status: 'success',
      }));
    }

    logAiRequest({ route: 'ai/generate-questions', requestId, outcome: 'success', latencyMs: Date.now() - startTime, model, ...usageFields(usage) });
    return sendQuestions(clarity, questions, reply.understanding);
  } catch (err: any) {
    // Two providers' safety filters blocked the text
    if (err?.code === 'AI_CONTENT_BLOCKED') return refuse('not_allowed', err.model);
    // 'fallback' when the built-in questions are sent instead, 'aborted' when the user already left
    const aborted = failureOutcome(err) === 'aborted';
    if (!aborted) {
      // Refund only when no provider answered. An answer that was paid for but unusable (cut off, rejected) keeps
      // its unit: otherwise repeating such a request would run paid model calls for free.
      if (!answeredBy) await releaseQuota(quota);
      afterResponse(recordAiFailureTrace({ userId: user?.id, nodeOrigin, err, latencyMs: Date.now() - startTime, model: answeredBy }));
      console.error('[GenerateQuestions] Error:', err?.code || err?.message || 'unknown');
    }
    logAiRequest({ route: 'ai/generate-questions', requestId, outcome: aborted ? 'aborted' : 'fallback', latencyMs: Date.now() - startTime, code: err?.code });
    // No JSON at all can be a refusal in plain words ("I can't help with that"): then no specialist questions either
    return sendQuestions('vague', err?.code === 'QUESTIONS_UNREADABLE' ? NEUTRAL_QUESTIONS : fallbackQuestionsFor(ideaText, profile));
  }
}
