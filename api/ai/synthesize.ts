import { randomUUID } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { authenticateRequest } from '../_lib/auth.js';
import { sanitizeAndDelimitPrompt, checkPromptInjection, reserveQuota, releaseQuota, sendQuotaDenied, recordExecutionTrace } from '../_lib/security.js';
import { executeAiCompletion, AI_OUTPUT_BUDGET, sumUsage, tokensForTrace, type TokenUsage } from '../_lib/ai.js';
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
import { buildDocumentPrompt, chooseDepth, readDepth } from '../_lib/depth.js';
import { PROMPT_VERSION } from '../_lib/promptVersion.js';
import { getUseCaseProfile, roleKey, UNDERSTANDING_FIELDS, validatePromptAgainstForbiddenTerms, type Understanding } from '../_lib/useCaseProfiles.js';
import { validateSynthesisOutput, sanitizePromptOutput } from '../_lib/validation.js';
import { improveDocument, publicIssues, qualityStatus, type QualityStatus } from '../_lib/documentRepair.js';
import { readAssumptions } from '../_lib/documentSections.js';
import { checkDocument } from '../_lib/promptChecks.js';
import { getGroundedFacts } from '../_lib/ragGrounding.js';
import { recordRefusal, rejectedIdea, sendNeedsDetailError } from '../_lib/ideaGate.js';
import { createMarkerGuard, findMarker } from '../_lib/contentRules.js';

type SynthesisAnswer = { questionId: string; value: string | string[] };
type SynthesisQuestion = { id: string; questionText: string; options?: string[] };

/** The choices of a question, only for the check of the finished document. Odd values are left out, never an error. */
const readOptions = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((o): o is string => typeof o === 'string' && o.trim().length > 0 && o.length <= 200).slice(0, 10) : [];

const asText = (v: unknown): string | null =>
  typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : null;

/**
 * Reads and checks the request body. Before, a non-string idea reached `.trim()`, and a `null` entry or a non-list
 * in `answers` reached `answers.map(a => a.questionId)`: both crashed the request outside its error handling.
 * Numbers and booleans in answers and ids are accepted as text (a free-text answer like 42 is a fair answer).
 */
function readSynthesisInput(body: Record<string, unknown>):
  | { error: string }
  | { rawIdea: string; targetType: string; answers: SynthesisAnswer[]; questions: SynthesisQuestion[]; understanding: Understanding | null } {
  const idea = body.idea && typeof body.idea === 'object' && !Array.isArray(body.idea) ? body.idea : {};
  let ideaField = readTextField(idea, ['rawText', 'ideaText']);
  if ('error' in ideaField) return ideaField;
  if (!ideaField.value) ideaField = readTextField(body, ['rawText', 'ideaText']);
  if ('error' in ideaField) return ideaField;
  let typeField = readTextField(idea, ['targetType']);
  if ('error' in typeField) return typeField;
  if (!typeField.value) typeField = readTextField(body, ['targetType']);
  if ('error' in typeField) return typeField;

  const rawAnswers = body.answers ?? [];
  const rawQuestions = body.questions ?? [];
  if (!Array.isArray(rawAnswers)) return { error: 'answers must be a list' };
  if (!Array.isArray(rawQuestions)) return { error: 'questions must be a list' };

  const answers: SynthesisAnswer[] = [];
  for (const a of rawAnswers) {
    if (!a || typeof a !== 'object') return { error: 'Each answer must be an object with questionId and value' };
    const questionId = asText((a as any).questionId) ?? '';
    const rawValue = (a as any).value;
    let value: string | string[];
    if (Array.isArray(rawValue)) {
      const parts = rawValue.map(asText);
      if (parts.some((p) => p === null)) return { error: 'Each answer value must be text or a list of texts' };
      value = parts as string[];
    } else if (rawValue === undefined || rawValue === null) {
      value = '';
    } else {
      const text = asText(rawValue);
      if (text === null) return { error: 'Each answer value must be text or a list of texts' };
      value = text;
    }
    answers.push({ questionId, value });
  }

  const questions: SynthesisQuestion[] = [];
  for (const q of rawQuestions) {
    if (!q || typeof q !== 'object') return { error: 'Each question must be an object with id and questionText' };
    const questionText = (q as any).questionText;
    if (questionText !== undefined && questionText !== null && typeof questionText !== 'string') {
      return { error: 'Each questionText must be text' };
    }
    const options = readOptions((q as any).options);
    questions.push({ id: asText((q as any).id) ?? '', questionText: questionText ?? '', ...(options.length ? { options } : {}) });
  }

  // Sent only when the user corrected something, so an unreadable one is an error and not silently ignored
  let understanding: Understanding | null = null;
  if (body.understanding !== undefined && body.understanding !== null) {
    const raw = body.understanding as Record<string, unknown>;
    if (typeof raw !== 'object' || Array.isArray(raw)) return { error: 'understanding must be an object with goal, audience and result' };
    understanding = { goal: null, audience: null, result: null };
    for (const field of UNDERSTANDING_FIELDS) {
      const value = raw[field] ?? null;
      if (value !== null && typeof value !== 'string') return { error: `understanding.${field} must be text or null` };
      // One line each: it cannot look like another part of the request
      understanding[field] = value?.replace(/\s+/g, ' ').trim() || null;
    }
  }

  return { rawIdea: ideaField.value, targetType: typeField.value || 'coding-agent', answers, questions, understanding };
}

/** Returns a message for the first over-long input, or null (checked before any quota is reserved). */
function findInputLimitError(
  rawIdea: string,
  targetType: string,
  answers: Array<{ questionId: string; value: string | string[] }>,
  questions: Array<{ id: string; questionText: string }>,
  understanding: Understanding | null
): string | null {
  const ideaError = firstLengthError([
    [rawIdea, INPUT_LIMITS.idea, 'rawIdea'],
    [targetType, INPUT_LIMITS.targetType, 'targetType'],
    ...UNDERSTANDING_FIELDS.map((f): [string | undefined, number, string] => [understanding?.[f] ?? undefined, INPUT_LIMITS.understanding, `understanding.${f}`]),
  ]);
  if (ideaError) return ideaError;

  if (Array.isArray(answers)) {
    if (answers.length > INPUT_LIMITS.answers) return `answers must contain at most ${INPUT_LIMITS.answers} items`;
    for (const a of answers) {
      const value = Array.isArray(a?.value) ? a.value.join(', ') : a?.value;
      const error = firstLengthError([[value, INPUT_LIMITS.answerValue, 'Each answer value'], [a?.questionId, INPUT_LIMITS.questionId, 'Each questionId']]);
      if (error) return error;
    }
  }
  if (Array.isArray(questions)) {
    if (questions.length > INPUT_LIMITS.questions) return `questions must contain at most ${INPUT_LIMITS.questions} items`;
    for (const q of questions) {
      const error = firstLengthError([[q?.questionText, INPUT_LIMITS.questionText, 'Each questionText'], [q?.id, INPUT_LIMITS.questionId, 'Each question id']]);
      if (error) return error;
    }
  }
  return null;
}

/**
 * The clarification part of the user message. Questions the user skipped are listed as open, so the model decides them
 * and says so under "Assumptions"; before, they were left out (or sent as "question: " with nothing behind it).
 */
function describeAnswers(answers: SynthesisAnswer[], questions: SynthesisQuestion[]): string {
  const textOf = (a: SynthesisAnswer) => (Array.isArray(a.value) ? a.value.filter((v) => v.trim()).join(', ') : a.value.trim());
  const given = answers.filter((a) => textOf(a));
  const open = [
    ...questions.filter((q) => q.questionText && !given.some((a) => a.questionId === q.id)).map((q) => q.questionText),
    ...answers.filter((a) => !textOf(a) && !questions.some((q) => q.id === a.questionId)).map((a) => a.questionId),
  ];
  const lines = given.map((a) => `- ${questions.find((q) => q.id === a.questionId)?.questionText || a.questionId}: ${textOf(a)}`);
  return (
    (lines.length > 0 ? `\n\nUser Answers to Clarifications:\n${lines.join('\n')}` : '') +
    (open.length > 0 ? `\n\nQuestions The User Left Open (decide these and list each under Assumptions):\n${open.map((q) => `- ${q}`).join('\n')}` : '')
  );
}

/** The summary the user corrected. It ranks above the idea and below the answers. */
function describeUnderstanding(understanding: Understanding | null): string {
  const lines = UNDERSTANDING_FIELDS.filter((f) => understanding?.[f]).map((f) => `- ${{ goal: 'Goal', audience: 'Audience', result: 'Result' }[f]}: ${understanding![f]}`);
  return lines.length ? `\n\nWhat The User Confirmed (where it differs from the Concept, this counts; the answers below count more than both):\n${lines.join('\n')}` : '';
}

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
  const allowed = await enforceRateLimit(req, res, 'synthesize', user?.id || ip, isPaid);
  if (!allowed) return;

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const input = readSynthesisInput(body);
  if ('error' in input) {
    return res.status(400).json({ error: input.error });
  }
  const { rawIdea, targetType, answers, questions, understanding } = input;

  if (!rawIdea) {
    return res.status(400).json({ error: 'rawIdea is required' });
  }

  const limitError = findInputLimitError(rawIdea, targetType, answers, questions, understanding);
  if (limitError) {
    return res.status(400).json({ error: limitError });
  }

  // Calling this route directly must not get around the check of the question step: no AI call and no quota for "hii"
  const junk = rejectedIdea(rawIdea, { route: 'ai/synthesize', requestId, startTime });
  if (junk) return sendNeedsDetailError(res, junk);

  // Server-side usage quota (per user, or per client IP for anonymous callers); fails closed
  const quota = await reserveQuota({ bucket: 'generation', endpoint: 'ai/synthesize', user, ip });
  if (!quota.allowed) return sendQuotaDenied(res, quota);

  // Security: Check for prompt injection
  const confirmed = describeUnderstanding(understanding);
  checkPromptInjection(`${rawIdea}${confirmed}`, user?.id, ip);

  // Retrieve active use case profile
  const profile = getUseCaseProfile(targetType);

  // Construct structured clarification summary
  const clarificationContext = describeAnswers(answers, questions);

  const understood = UNDERSTANDING_FIELDS.map((f) => understanding?.[f]).filter(Boolean).join('\n');
  const depth = chooseDepth(
    rawIdea,
    answers.map((a) => ({ value: a.value, options: questions.find((q) => q.id === a.questionId)?.options })),
    understood,
    readDepth(body.depth)
  );
  const ragFacts = getGroundedFacts(understood ? `${rawIdea}\n${understood}` : rawIdea, targetType);
  const systemPrompt = buildDocumentPrompt(targetType, depth, ragFacts.groundedFactsBlock);

  const request = `Concept: ${rawIdea}\nTarget Type: ${profile.name} (${profile.id})${confirmed}${clarificationContext}`;
  const userContent = sanitizeAndDelimitPrompt(request);

  const wantsStream = Boolean(body.stream || req.query.stream === 'true' || req.headers.accept?.includes('text/event-stream'));

  // One budget for the whole request (initial call + any repair), under Vercel's 60 s function limit
  const deadlineAt = aiDeadlineFrom(startTime);
  // Stops the paid provider call when the user closes the tab or cancels
  const signal = clientAbortSignal(res);

  // Fixed words for the usage record, no text of the user
  const labels = (quality: QualityStatus) => ({ type: roleKey(profile.id), depth, promptVersion: PROMPT_VERSION, quality });

  // The rule for "not_a_request" (no change to a prompt) is only in the refine prompt, so here it means no document either
  const refuse = (reason: 'not_allowed' | 'needs_support' | 'not_a_request', model?: string, usage?: TokenUsage) => {
    recordRefusal(reason, { route: 'ai/synthesize', nodeOrigin: 'Wizard.synthesize', requestId, startTime, ip, userId: user?.id, model, usage, stream: wantsStream, document: labels('passed') });
    return sendNeedsDetailError(res, reason);
  };
  const improve = (document: string, truncated: boolean, onRepair?: () => void) =>
    improveDocument({
      document,
      truncated,
      idea: rawIdea,
      request,
      targetType,
      deadlineAt,
      onRepair,
      findFaults: (text) => checkDocument(text, { idea: rawIdea, understanding: understood, questions, answers, targetType }),
      callAi: (userPrompt, system, options) => executeAiCompletion(userPrompt, system, user?.id, undefined, Math.min(0.2, profile.temperature), { ...options, signal }),
    });
  // Opened as late as possible: a refusal must be an ordinary 422. After a 200, the desktop app would take it for a
  // server fault and send the text to the user's own provider.
  const openStream = () => {
    if (res.headersSent) return;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
  };

  const send = (event: object) => {
    openStream();
    res.write(`data: ${JSON.stringify(event)}\n\n`);
    if (typeof (res as any).flush === 'function') (res as any).flush();
  };

  // Set when the first call has answered: from then on the request was paid for
  let answered: { text: string; model: string; usage?: TokenUsage } | null = null;
  // One usage record per request, with the tokens of all its AI calls
  const recordUsage = (model: string, usage: TokenUsage | undefined, text: string, delivered?: Pick<Parameters<typeof recordExecutionTrace>[0], 'id' | 'document'>) => {
    if (!user?.id) return;
    // Recorded after the answer: the answer never waits on a database write
    afterResponse(recordExecutionTrace({
      userId: user.id,
      nodeOrigin: 'Wizard.synthesize',
      modelTarget: model,
      tokensUsed: tokensForTrace(usage, Math.max(500, Math.round(text.length / 3.5))),
      latencyMs: Date.now() - startTime,
      status: 'success',
      ...delivered,
    }));
  };
  try {
    const guard = wantsStream ? createMarkerGuard((token) => send({ token }), request) : null;
    const { text, model, truncated, stopReason, usage } = await executeAiCompletion(
      userContent,
      systemPrompt,
      user?.id,
      guard ? (token) => guard.push(token) : undefined,
      profile.temperature,
      { deadlineAt, maxOutputTokens: AI_OUTPUT_BUDGET.synthesize, signal }
    );
    answered = { text, model, usage };
    // In a stream, a title or a sentence may already be out: then the refusal is the last event
    const marker = findMarker(text, request);
    if (marker) return refuse(marker, model, usage);
    guard?.flush();

    // In a stream the user already reads the first document; the last event brings the final one
    const improved = await improve(sanitizePromptOutput(text), Boolean(truncated), wantsStream ? () => send({ phase: 'checking' }) : undefined);
    // A repair call is paid too, so the trace counts both calls
    const totalUsage = sumUsage(usage, improved.usage);
    const finalText = improved.document;
    const effectiveModel = improved.model ?? model;
    const finalValidation = validateSynthesisOutput(finalText, targetType, rawIdea);
    if (!finalValidation.isValid) {
      // Only the kinds of issues: their text could repeat the document
      console.warn(`[Synthesize] The document has open issues (${[...new Set(finalValidation.issues.map((i) => i.type))].join(', ')}).`);
    }
    // The client can rate the document by this id. The row is written after the answer; without a row a rating is a 404.
    const generationId = user?.id ? `TRC-${randomUUID()}` : undefined;
    const status = qualityStatus(improved);
    recordUsage(effectiveModel, totalUsage, finalText, { id: generationId, document: labels(status) });
    const contract = {
      ...(generationId ? { generationId } : {}),
      promptVersion: PROMPT_VERSION,
      depth,
      quality: { status, issues: publicIssues(improved.faults) },
      assumptions: readAssumptions(finalText),
    };
    logAiRequest({ route: 'ai/synthesize', requestId, outcome: 'success', latencyMs: Date.now() - startTime, model: effectiveModel, ...(wantsStream ? { stream: true } : {}), ...(truncated ? { truncated: true } : {}), ...usageFields(totalUsage) });

    const validation = finalValidation.isValid && !truncated ? 'passed' : 'warning';
    if (wantsStream) {
      const flagged = [...validatePromptAgainstForbiddenTerms(finalText, profile.id).foundTerms, ...finalValidation.forbiddenTermsFound];
      send({
        done: true,
        modelTarget: effectiveModel,
        latencyMs: Date.now() - startTime,
        profileId: profile.id,
        validation: flagged.length ? 'warning' : validation,
        flaggedTerms: Array.from(new Set(flagged)),
        missingSections: finalValidation.missingSections,
        promptText: finalText.trim(),
        ...contract,
        // Only present when the answer was cut off at the output limit
        ...(truncated ? { truncated: true, message: cutOffMessage(stopReason) } : {}),
      });
      res.write('data: [DONE]\n\n');
      res.end();
      return;
    }
    return res.status(200).json({
      promptText: finalText.trim(),
      modelTarget: effectiveModel,
      latencyMs: Date.now() - startTime,
      ...contract,
      // Only present when the answer was cut off at the output limit
      ...(truncated ? { truncated: true } : {}),
      useCaseProfile: {
        id: profile.id,
        name: profile.name,
        temperature: profile.temperature,
        validation,
        flaggedTerms: finalValidation.forbiddenTermsFound,
        missingSections: finalValidation.missingSections,
      },
    });
  } catch (err: any) {
    // Two providers' safety filters blocked the text (only possible before anything was sent)
    if (err?.code === 'AI_CONTENT_BLOCKED' && !res.headersSent) return refuse('not_allowed', err.model);
    const outcome = failureOutcome(err);
    // A user who left keeps their quota decision as is (refunding it would make "start and cancel" free)
    if (outcome === 'error') {
      // Refund only when no provider answered. An answer that was paid for but unusable (cut off, rejected) keeps
      // its unit: otherwise repeating such a request would run paid model calls for free.
      if (!answered) await releaseQuota(quota);
      afterResponse(recordAiFailureTrace({ userId: user?.id, nodeOrigin: 'Wizard.synthesize', err, latencyMs: Date.now() - startTime }));
      console.error('[Synthesize] Error:', err);
    } else if (answered) {
      // They left while the finished document was checked: the first call was still used
      recordUsage(answered.model, answered.usage, answered.text);
    }
    logAiRequest({ route: 'ai/synthesize', requestId, outcome, latencyMs: Date.now() - startTime, code: err?.code, stream: wantsStream });
    // Clients that asked for a stream get other failures as an event, as before
    if (wantsStream && outcome === 'error') openStream();
    return sendAiFailure(res, err, 'Prompt synthesis failed on server', requestId);
  }
}
