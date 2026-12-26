import type { VercelRequest, VercelResponse } from '@vercel/node';
import { authenticateRequest } from '../_lib/auth.js';
import { sanitizeAndDelimitPrompt, checkPromptInjection, reserveQuota, releaseQuota, sendQuotaDenied, recordExecutionTrace } from '../_lib/security.js';
import { AiCompletionError, type TokenUsage, executeAiCompletion, refineOutputBudget, truncatedOutputError, tokensForTrace } from '../_lib/ai.js';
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
} from '../_lib/aiHttp.js';
import { enforceRateLimit, getClientIp } from '../_lib/rateLimiter.js';
import { buildRefineSystemPrompt, extractRefineResult, REFINE_SECTION_RULE } from '../_lib/aiPrompts.js';
import { readSectionAnswer } from '../_lib/documentRepair.js';
import { changedSections, findNamedSection, findSection, replaceSection } from '../_lib/documentSections.js';
import { inferRoleFromDocument, stripInternalChecklist } from '../_lib/validation.js';
import { roleKey } from '../_lib/useCaseProfiles.js';
import { INSTRUCTION_MESSAGE, recordRefusal, rejectedIdea, sendNeedsDetailError } from '../_lib/ideaGate.js';
import { findLineMarker, findMarker, readMarker, type MarkerReason } from '../_lib/contentRules.js';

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
  const allowed = await enforceRateLimit(req, res, 'refine', user?.id || ip, isPaid);
  if (!allowed) return;

  const body = req.body || {};
  const promptField = readTextField(body, ['currentPrompt', 'prompt']);
  const instructionField = readTextField(body, ['instruction', 'refinement']);
  const typeField = readTextField(body, ['targetType']);
  const sectionField = readTextField(body, ['section']);
  for (const field of [promptField, instructionField, typeField, sectionField]) {
    if ('error' in field) return res.status(400).json({ error: field.error });
  }
  const currentPrompt = (promptField as { value: string }).value;
  const instruction = (instructionField as { value: string }).value;
  const targetType = (typeField as { value: string }).value;

  if (!currentPrompt || !instruction) {
    return res.status(400).json({ error: 'currentPrompt and instruction are required' });
  }

  const limitError = firstLengthError([
    [currentPrompt, INPUT_LIMITS.currentPrompt, 'currentPrompt'],
    [instruction, INPUT_LIMITS.instruction, 'instruction'],
    [(sectionField as { value: string }).value, INPUT_LIMITS.sectionHeading, 'section'],
    [targetType, INPUT_LIMITS.targetType, 'targetType'],
  ]);
  if (limitError) {
    return res.status(400).json({ error: limitError });
  }

  // "hii" is not a change request: no AI call and no quota for it (it did count for the rate limit above)
  const junk = rejectedIdea(instruction, { route: 'ai/refine', requestId, startTime });
  if (junk) return sendNeedsDetailError(res, junk, INSTRUCTION_MESSAGE);

  // Server-side usage quota (per user, or per client IP for anonymous callers); fails closed
  const quota = await reserveQuota({ bucket: 'assist', endpoint: 'ai/refine', user, ip });
  if (!quota.allowed) return sendQuotaDenied(res, quota);

  checkPromptInjection(instruction, user?.id, ip);

  // The role decides which rules apply (an image prompt must not get the coding rules). The website does not send
  // it yet, so it is read from the document's own sections; unknown -> only the universal rules.
  const role = targetType ? roleKey(targetType) : inferRoleFromDocument(currentPrompt);
  // One section: the AI reads the whole document and writes only this part. A heading that does not exist, or that
  // exists twice, means the whole document, as without this field.
  const section = findNamedSection(currentPrompt, (sectionField as { value: string }).value);
  const systemPrompt = section ? `${buildRefineSystemPrompt(role)}\n\n${REFINE_SECTION_RULE}` : buildRefineSystemPrompt(role);
  const payload = `EXISTING PROMPT:\n${currentPrompt}${section ? `\n\nSECTION TO CHANGE:\n${section.heading}` : ''}\n\nREFINEMENT INSTRUCTION:\n${instruction}`;
  const safeContent = sanitizeAndDelimitPrompt(payload);

  // No document is sent back, so the client keeps the one it has
  const refuse = (reason: MarkerReason, model?: string, usage?: TokenUsage) => {
    recordRefusal(reason, { route: 'ai/refine', nodeOrigin: 'RefineModal.refine', requestId, startTime, ip, userId: user?.id, model, usage });
    return sendNeedsDetailError(res, reason, reason === 'not_a_request' ? INSTRUCTION_MESSAGE : undefined);
  };

  let answered = false;
  try {
    const { text, model, truncated, stopReason, usage } = await executeAiCompletion(safeContent, systemPrompt, user?.id, undefined, undefined, {
      // One AI budget counted from the request's arrival, so sign-in and quota time cannot push it past Vercel's 60 s
      deadlineAt: aiDeadlineFrom(startTime),
      maxOutputTokens: refineOutputBudget(section ? section.end - section.start : currentPrompt.length),
      signal: clientAbortSignal(res),
    });
    answered = true;
    const marker = findMarker(text, payload);
    if (marker) return refuse(marker, model, usage);
    // A rewrite cut off at the output limit would replace the user's prompt with half of one: refuse it instead
    if (truncated) {
      const cutOff = truncatedOutputError(stopReason);
      cutOff.model = model; // so the failed-call trace names the model that was cut off
      throw cutOff;
    }
    const extracted = extractRefineResult(text, section ? '' : currentPrompt, instruction);
    // The marker inside the answer's own tags. At the start of a longer text it can be a word of the user's document.
    for (const part of [extracted.updatedMarkdown, extracted.summary]) {
      const tagged = part.trim().includes('\n') ? findLineMarker(part, payload) : readMarker(part);
      if (tagged) return refuse(tagged, model, usage);
    }
    // Same clean-up as a synthesized document: never hand back Bedrock's internal self-audit checklist
    extracted.updatedMarkdown = stripInternalChecklist(extracted.updatedMarkdown);
    if (section) {
      // Some models send the whole document anyway: then only the wanted section is taken from it
      const whole = findSection(extracted.updatedMarkdown, section.heading);
      const answer = whole ? extracted.updatedMarkdown.slice(whole.start, whole.end) : extracted.updatedMarkdown;
      const written = readSectionAnswer(answer, section.heading);
      const document = written && written !== 'ok' ? replaceSection(currentPrompt, section.heading, written) : null;
      // Something that is not this section must never end up in the user's document
      if (!document) throw new AiCompletionError('AI_ALL_PROVIDERS_FAILED', 'The section could not be changed this time. Your document is unchanged. Please try again.', model);
      extracted.updatedMarkdown = document;
    }

    if (user?.id) {
      // Recorded after the answer: the response never waits on a database write
      afterResponse(recordExecutionTrace({
        userId: user.id,
        nodeOrigin: 'RefineModal.refine',
        modelTarget: model,
        tokensUsed: tokensForTrace(usage, Math.max(400, Math.round(extracted.updatedMarkdown.length / 3.5))),
        latencyMs: Date.now() - startTime,
        status: 'success',
      }));
    }

    logAiRequest({ route: 'ai/refine', requestId, outcome: 'success', latencyMs: Date.now() - startTime, model, ...usageFields(usage) });
    return res.status(200).json({
      updatedMarkdown: extracted.updatedMarkdown,
      summary: extracted.summary,
      changedSections: changedSections(currentPrompt, extracted.updatedMarkdown),
      modelTarget: model,
    });
  } catch (err: any) {
    // Two providers' safety filters blocked the text
    if (err?.code === 'AI_CONTENT_BLOCKED') return refuse('not_allowed', err.model);
    const outcome = failureOutcome(err);
    if (outcome === 'error') {
      // Refund only when no provider answered. An answer that was paid for but unusable (cut off, rejected) keeps
      // its unit: otherwise repeating such a request would run paid model calls for free.
      if (!answered) await releaseQuota(quota);
      afterResponse(recordAiFailureTrace({ userId: user?.id, nodeOrigin: 'RefineModal.refine', err, latencyMs: Date.now() - startTime }));
      console.error('[Refine] Error:', err);
    }
    logAiRequest({ route: 'ai/refine', requestId, outcome, latencyMs: Date.now() - startTime, code: err?.code });
    return sendAiFailure(res, err, 'Prompt refinement failed', requestId);
  }
}
