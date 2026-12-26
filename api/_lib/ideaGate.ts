import type { VercelResponse } from '@vercel/node';
import { checkIdeaInput, type InputGateReason } from './inputGate.js';
import { afterResponse, logAiRequest, usageFields } from './aiHttp.js';
import { tokensForTrace, type TokenUsage } from './ai.js';
import { NOT_ALLOWED_MESSAGE } from './contentRules.js';
import { logSecurityEvent } from './db.js';
import { recordExecutionTrace } from './security.js';
import type { AiRefusal, UseCaseProfileId } from './useCaseProfiles.js';

/**
 * What a user gets instead of questions or a document ("hii", "what is 2+2", a harmful request). Every text here is
 * fixed: the user's own words are never repeated, in the answer or in the log.
 */
export type NeedsDetailReason = InputGateReason | AiRefusal;

interface Refusal {
  code: 'IDEA_NEEDS_DETAIL' | 'IDEA_NOT_ALLOWED' | 'IDEA_NEEDS_SUPPORT';
  message: string;
  showExamples: boolean;
  /** "Continue anyway". Only an opinion of the model can be overruled, never the fixed check or a safety decision. */
  canOverride: boolean;
}

export const IDEA_MESSAGE = 'Tell Bedrock what you want to make, and it will ask the right questions.';
const JUNK: Refusal = { code: 'IDEA_NEEDS_DETAIL', message: IDEA_MESSAGE, showExamples: true, canOverride: false };

/** One row per reason: a new reason does not compile without its message, examples, override and code. */
const REFUSALS: Record<NeedsDetailReason, Refusal> = {
  empty: JUNK,
  no_letters: JUNK,
  greeting: JUNK,
  test_text: JUNK,
  keyboard_mash: JUNK,
  not_a_request: { ...JUNK, canOverride: true },
  off_topic: {
    code: 'IDEA_NEEDS_DETAIL',
    message: "That's not something Bedrock can help with. Bedrock turns your ideas into ready-to-use prompts for apps, images, videos, writing and more.",
    showExamples: true,
    canOverride: true,
  },
  not_allowed: { code: 'IDEA_NOT_ALLOWED', message: NOT_ALLOWED_MESSAGE, showExamples: false, canOverride: false },
  needs_support: {
    code: 'IDEA_NEEDS_SUPPORT',
    message:
      "It sounds like you may be going through a very hard time. You don't have to face it alone. In India you can call Tele-MANAS on 14416, free and at any hour. In other countries, findahelpline.com lists free helplines. If you are in danger right now, call your local emergency number.",
    showExamples: false,
    canOverride: false,
  },
};

/** Whether "Continue anyway" may overrule this decision of the model. */
export const canOverride = (reason: NeedsDetailReason): boolean => REFUSALS[reason].canOverride;

export const INSTRUCTION_MESSAGE = 'Tell Bedrock what to change in the prompt, for example "make it shorter" or "add a section about testing".';

const EXAMPLES: Record<UseCaseProfileId, [string, string, string]> = {
  'coding-agent': ['A booking site for my hair salon', 'A to-do app with reminders for my team', 'A script that renames my photos by date'],
  'image-prompt': ['A logo for my cafe', 'A poster of a lighthouse in a storm', 'A product photo of a leather bag'],
  'video-generation': ['A 10-second clip of rain on a neon street', 'A product video for my running shoes', 'A drone flight over a mountain lake'],
  writing: ['A blog post about working from home', 'A speech for my sister\'s wedding', 'A newsletter about local food'],
  'freelance-brief': ['A contract for designing a restaurant logo', 'A brief for a 5-page company website', 'An agreement for writing 10 blog articles'],
  pitch: ['A pitch for an app that reduces food waste', 'A hackathon demo that helps nurses plan shifts', 'An investor pitch for my bike repair service'],
  'no-code': ['A membership app for my gym in Bubble', 'A client portal without writing code', 'An app to track orders for my bakery'],
};

export function needsDetailAnswer(reason: NeedsDetailReason, profileId: UseCaseProfileId) {
  const { message, showExamples } = REFUSALS[reason];
  return {
    status: 'needs_detail' as const,
    reason,
    message,
    examples: showExamples ? EXAMPLES[profileId] : [],
    canOverride: canOverride(reason),
  };
}

/** Same answer for clients without responseVersion 2, and for the routes that have no question step. */
export function sendNeedsDetailError(res: VercelResponse, reason: NeedsDetailReason, message: string = REFUSALS[reason].message) {
  const refusal = { error: message, code: REFUSALS[reason].code, reason };
  if (!res.headersSent) return res.status(422).json(refusal);
  // A stream that already sent text: the clients read an event with `error` as the end, and the code says why
  res.write(`data: ${JSON.stringify({ ...refusal, message })}\n\n`);
  res.write('data: [DONE]\n\n');
  res.end();
}

/**
 * Stores and logs a refusal by the AI: a trace for a signed-in user, one log line, and a security event for
 * "not_allowed". Never the text or the kind of harm. That somebody is in a crisis is health information, so
 * "needs_support" must look like an ordinary record of the same place: small talk in the plain question step, an
 * answered request everywhere else. For a document that includes its quality labels (`document`): a record without them
 * would stand out. The quota unit stays used, because the AI was called.
 */
export function recordRefusal(
  reason: AiRefusal,
  ctx: { route: string; nodeOrigin: string; requestId: string; startTime: number; ip: string; userId?: string; model?: string; usage?: TokenUsage; stream?: boolean; document?: Parameters<typeof recordExecutionTrace>[0]['document'] }
): void {
  const stored = reason !== 'needs_support' ? reason : ctx.nodeOrigin === 'Wizard.generateQuestions' ? 'not_a_request' : 'success';
  const latencyMs = Date.now() - ctx.startTime;
  if (ctx.userId) {
    afterResponse(
      recordExecutionTrace({
        userId: ctx.userId,
        nodeOrigin: ctx.nodeOrigin,
        modelTarget: ctx.model ?? 'unavailable',
        tokensUsed: tokensForTrace(ctx.usage, ctx.nodeOrigin === 'Wizard.synthesize' ? 500 : 400),
        latencyMs,
        status: stored,
        ...(stored === 'success' && ctx.document ? { document: ctx.document } : {}),
      })
    );
  }
  if (stored === 'not_allowed') {
    afterResponse(
      logSecurityEvent({
        userId: ctx.userId,
        eventType: 'CONTENT_NOT_ALLOWED',
        severity: 'WARN',
        // Never both: deleting an account clears the account id here, but not an address
        ipAddress: ctx.userId ? undefined : ctx.ip,
        endpoint: ctx.route,
        message: 'A request was refused because its content is not allowed',
      })
    );
  }
  logAiRequest({
    route: ctx.route,
    requestId: ctx.requestId,
    ...(stored === 'success' ? { outcome: 'success' } : { outcome: 'rejected_input', code: stored }),
    latencyMs,
    ...(ctx.model ? { model: ctx.model } : {}),
    ...(ctx.stream ? { stream: true } : {}),
    ...usageFields(ctx.usage),
  });
}

/**
 * The check that needs no AI. Call it after the rate limit and the length check and BEFORE reserveQuota, so junk costs
 * no AI call and no quota but still counts for the rate limit. Returns the reason (already logged) or null to go on.
 */
export function rejectedIdea(text: string, ctx: { route: string; requestId: string; startTime: number }): InputGateReason | null {
  const gate = checkIdeaInput(text);
  if (gate.ok) return null;
  logAiRequest({ route: ctx.route, requestId: ctx.requestId, outcome: 'rejected_input', latencyMs: Date.now() - ctx.startTime, code: gate.reason });
  return gate.reason;
}
