import {
  REFINE_SECTION_RULE,
  buildRefineSystemPrompt,
  extractRefineResult,
  sanitizeRenderedPrompt,
} from './aiPrompts';
import { FORCED_REQUEST_RULE, UNDERSTANDING_RULE } from './questionPrompts';
import {
  DEPTHS,
  chooseDepth,
  readDepth,
  buildDocumentPrompt,
  type Depth,
} from './depth';
import {
  changedSections,
  findNamedSection,
  findSection,
  readAssumptions,
  replaceSection,
  type Assumption,
} from './documentSections';
import {
  improveDocument,
  publicIssues,
  qualityStatus,
  readSectionAnswer,
  type QualityCheck,
} from './documentRepair';
import { checkDocument } from './promptChecks';
import { PROMPT_VERSION } from './promptVersion';
import { checkIdeaInput, type InputGateReason } from './inputGate';
import {
  findLineMarker,
  findMarker,
  readMarker,
  type MarkerReason,
} from './contentRules';
import {
  getUseCaseProfile,
  classifyUseCase,
  validatePromptAgainstForbiddenTerms,
  USE_CASE_PROFILES,
  NEUTRAL_QUESTIONS,
  fallbackQuestionsFor,
  parseQuestionReply,
  readUnderstanding,
  suggestProfile,
  roleKey,
  type UseCaseProfileId,
  type QuestionReply,
  type QuestionIntent,
  type Understanding,
} from './useCaseProfiles';
import {
  callLLM,
  callLLMWithMeta,
  getModelTuning,
  MODEL_TUNING_TABLE,
  buildTunedPrompt,
  classifyModelTier,
  TIER_DEFAULTS,
  type LLMPurpose,
  type FewShotExample,
} from './callLLM';
import {
  validateSynthesisOutput,
  validateQuestionsOutput,
  buildRepairMessage,
  sanitizePromptOutput,
  detectForbiddenTerms,
  isIdeaRequestingCode,
  normalizeQuestions,
  inferRoleFromDocument,
  type ValidationResult,
  type ValidationIssue,
} from './validation';
import {
  getActiveModelSettings,
  checkTokenBudgetGuard,
  recordTokenUsage,
  createStreamingPacer,
  isLocalVaultOnly,
} from './appSettings';
import { isDesktopApp } from './platform';
import { reportSyncProblem, describeSaveLimit } from './syncNotice';
import { parseQuotaResponse } from './quotaErrors';
import { GROQ_MAIN_MODEL, GROQ_FAST_MODEL, replaceRetiredModel, groqModelExtras } from './retiredModels';
export type {

  ModelTuningConfig,
  ModelTier,
  LLMPurpose,
  FewShotExample,
  CallLLMOptions,
  CallLLMResult,
} from './callLLM';
export type { ValidationResult, ValidationIssue };
export { normalizeQuestions };
export {
  callLLM,
  callLLMWithMeta,
  getModelTuning,
  MODEL_TUNING_TABLE,
  buildTunedPrompt,
  classifyModelTier,
  TIER_DEFAULTS,
  getUseCaseProfile,
  classifyUseCase,
  validatePromptAgainstForbiddenTerms,
  USE_CASE_PROFILES,
  NEUTRAL_QUESTIONS,
  fallbackQuestionsFor,
  parseQuestionReply,
  readUnderstanding,
  validateSynthesisOutput,
  validateQuestionsOutput,
  buildRepairMessage,
  sanitizePromptOutput,
  detectForbiddenTerms,
  isIdeaRequestingCode,
};
export type { UseCaseProfileId, Understanding, Depth, Assumption, QualityCheck };
export { DEPTHS, PROMPT_VERSION, readDepth };

export type DepthChoice = Depth | 'auto';

export type QualityStatus = 'passed' | 'improved' | 'needs_attention';

export interface QualityIssue {
  check: QualityCheck;
  section?: string;
  questionId?: string;
}

export interface QualityReport {
  status: QualityStatus;
  issues: QualityIssue[];
}

export interface SynthesisResult {
  promptText: string;
  generationId?: string;
  promptVersion?: string;
  depth?: Depth;
  quality?: QualityReport;
  assumptions?: Assumption[];
  truncated?: boolean;
  message?: string;
  missingSections?: string[];
  flaggedTerms?: string[];
  modelTarget?: string;
}

export interface SynthesizeOptions {
  onToken?: (token: string) => void;
  onStreamReset?: () => void;
  onPhase?: (phase: 'checking') => void;
  understanding?: Understanding;
  depth?: DepthChoice;
  confirmRepair?: (info: { section: string; issueCount: number }) => Promise<boolean>;
  signal?: AbortSignal;
}

export interface RefineResult {
  updatedMarkdown: string;
  summary: string;
  changedSections?: string[];
  modelTarget?: string;
}

export interface RefineOptions {
  section?: string;
  targetType?: TargetTypeOption;
}

export const RATING_REASONS = [
  'ignored_my_answer',
  'too_generic',
  'too_long',
  'too_short',
  'wrong_facts',
  'not_what_i_meant',
] as const;
export type RatingReason = (typeof RATING_REASONS)[number];

export interface RatingResponse {
  ok?: boolean;
  unavailable?: boolean;
}

export type TargetTypeOption =
  | 'coding_agent'
  | 'coding-agent'
  | 'image_generation'
  | 'image-prompt'
  | 'writing'
  | 'freelancer_brief'
  | 'freelance-brief'
  | 'hackathon_pitch'
  | 'pitch'
  | 'no_code'
  | 'no-code'
  | 'video_generation'
  | 'video-generation'
  | string;

export interface IdeaPayload {
  ideaText: string;
  targetType: TargetTypeOption;
}

export type QuestionClarity = 'vague' | 'partial' | 'clear';

export interface QuestionsSuccessResult {
  status: 'questions';
  clarity: QuestionClarity;
  questions: Question[];
  suggestedProfile?: string;
  understanding?: Understanding;
}

export interface NeedsDetailResult {
  status: 'needs_detail';
  reason: string;
  message: string;
  examples: string[];
  canOverride: boolean;
}

export type GenerateQuestionsResult = QuestionsSuccessResult | NeedsDetailResult;

export interface GenerateQuestionsOptions {
  force?: boolean;
}

export const GENERATOR_TARGET_OPTIONS: ReadonlyArray<{ id: TargetTypeOption; label: string; tag: string }> = [
  { id: 'coding_agent', label: 'Coding Agent', tag: 'DEV' },
  { id: 'image_generation', label: 'Image Generation', tag: 'IMG' },
  { id: 'video_generation', label: 'Video Generation', tag: 'VIDEO' },
  { id: 'freelancer_brief', label: 'Freelancer', tag: 'BRIEF' },
  { id: 'hackathon_pitch', label: 'Hackathon', tag: 'PITCH' },
  { id: 'no_code', label: 'No-Code', tag: 'NOCODE' },
];

const SUGGESTED_PROFILE_MAP: Record<string, TargetTypeOption> = {
  'coding-agent': 'coding_agent',
  coding_agent: 'coding_agent',
  'image-prompt': 'image_generation',
  image_generation: 'image_generation',
  'video-generation': 'video_generation',
  video_generation: 'video_generation',
  'freelance-brief': 'freelancer_brief',
  freelancer_brief: 'freelancer_brief',
  pitch: 'hackathon_pitch',
  hackathon_pitch: 'hackathon_pitch',
  'no-code': 'no_code',
  no_code: 'no_code',
  // 'writing' is omitted while the Generator target picker does not offer a Writing option.
};

export interface SuggestedTargetSwitch {
  targetType: TargetTypeOption;
  label: string;
}

export function resolveSuggestedTarget(suggestedProfile?: string | null): SuggestedTargetSwitch | null {
  if (!suggestedProfile || typeof suggestedProfile !== 'string') return null;
  const targetId = SUGGESTED_PROFILE_MAP[suggestedProfile.trim().toLowerCase()];
  if (!targetId) return null;
  const option = GENERATOR_TARGET_OPTIONS.find((item) => item.id === targetId);
  return option ? { targetType: option.id, label: option.label } : null;
}

export interface Question {
  id: string;
  questionText: string;
  questionType: 'single_select' | 'multi_select' | 'free_text';
  options?: string[];
}

export interface Answer {
  questionId: string;
  value: string | string[];
}

export class ApiError extends Error {
  isApiKeyError: boolean;
  provider: string;
  statusCode?: number;
  code?: string;
  reason?: string;
  isSafetyBlock?: boolean;

  constructor(
    message: string,
    isApiKeyError = false,
    provider = 'AI Provider',
    statusCode?: number,
    extra?: { code?: string; reason?: string; isSafetyBlock?: boolean }
  ) {
    super(message);
    this.name = 'ApiError';
    this.isApiKeyError = isApiKeyError;
    this.provider = provider;
    this.statusCode = statusCode;
    if (extra?.code) this.code = extra.code;
    if (extra?.reason) this.reason = extra.reason;
    if (extra?.isSafetyBlock) this.isSafetyBlock = true;
  }
}

export const IDEA_GATE_MESSAGE = 'Tell Bedrock what you want to make, and it will ask the right questions.';
export const OFF_TOPIC_MESSAGE =
  "That's not something Bedrock can help with. Bedrock turns your ideas into ready-to-use prompts for apps, images, videos, writing and more.";
export const NOT_ALLOWED_MESSAGE =
  "Bedrock can't help with this because it may be harmful or inappropriate. If you meant something else, describe your idea in a different way.";
export const NEEDS_SUPPORT_MESSAGE =
  'It sounds like you may be going through a very hard time. You don\'t have to face it alone. In India you can call Tele-MANAS on 14416, free and at any hour. In other countries, findahelpline.com lists free helplines. If you are in danger right now, call your local emergency number.';
export const INSTRUCTION_GATE_MESSAGE =
  'Tell Bedrock what to change in the prompt, for example "make it shorter" or "add a section about testing".';

export const REFUSAL_CODES = new Set([
  'IDEA_NEEDS_DETAIL',
  'IDEA_NOT_ALLOWED',
  'IDEA_NEEDS_SUPPORT',
  'CONTENT_NOT_ALLOWED',
]);

export function reasonFromRefusalCode(code?: string): string {
  if (code === 'IDEA_NOT_ALLOWED' || code === 'CONTENT_NOT_ALLOWED') return 'not_allowed';
  if (code === 'IDEA_NEEDS_SUPPORT') return 'needs_support';
  return 'not_a_request';
}

export function refusalCodeFromReason(reason?: string): 'IDEA_NOT_ALLOWED' | 'IDEA_NEEDS_SUPPORT' | 'IDEA_NEEDS_DETAIL' {
  if (reason === 'not_allowed') return 'IDEA_NOT_ALLOWED';
  if (reason === 'needs_support') return 'IDEA_NEEDS_SUPPORT';
  return 'IDEA_NEEDS_DETAIL';
}

export function isRefusalError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { statusCode?: number; code?: string; isSafetyBlock?: boolean };
  return (
    e.statusCode === 422 ||
    Boolean(e.isSafetyBlock) ||
    (typeof e.code === 'string' && REFUSAL_CODES.has(e.code))
  );
}

export function providerSafetyBlockError(provider = 'AI Provider'): ApiError {
  return new ApiError(NOT_ALLOWED_MESSAGE, false, provider, 422, {
    code: 'IDEA_NOT_ALLOWED',
    reason: 'not_allowed',
    isSafetyBlock: true,
  });
}

const GEMINI_SAFETY_FINISH_REASONS = new Set([
  'SAFETY',
  'PROHIBITED_CONTENT',
  'BLOCKLIST',
  'SPII',
  'IMAGE_SAFETY',
  'IMAGE_PROHIBITED_CONTENT',
]);

export function detectGeminiSafetyBlock(json: any): boolean {
  const blockReason = String(json?.promptFeedback?.blockReason || '').toUpperCase();
  if (blockReason && blockReason !== 'BLOCK_REASON_UNSPECIFIED' && blockReason !== 'OTHER') {
    return true;
  }
  const finishReason = String(json?.candidates?.[0]?.finishReason || '').toUpperCase();
  return GEMINI_SAFETY_FINISH_REASONS.has(finishReason);
}

export function detectOpenAiSafetyBlock(json: any): boolean {
  const finish = String(json?.choices?.[0]?.finish_reason || '').toLowerCase();
  return finish === 'content_filter' || finish === 'content-filter';
}

export function detectAnthropicSafetyBlock(json: any): boolean {
  const stop = String(json?.stop_reason || json?.delta?.stop_reason || '').toLowerCase();
  return stop === 'refusal';
}

export function isSafetyBlockHttpError(status: number, rawText: string): boolean {
  if (status === 401 || status === 403 || status === 429 || status >= 500) return false;
  let combined = rawText;
  let codeText = '';
  try {
    const json = JSON.parse(rawText);
    codeText = [json?.error?.code, json?.error?.type, json?.error?.status, json?.code]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    combined = [json?.error?.message, json?.message, codeText].filter(Boolean).join(' ');
  } catch {
    // keep rawText
  }
  const lower = combined.toLowerCase();
  if (/content_policy_violation|content_filter|prohibited_content|responsibleaipolicyviolation/.test(codeText)) {
    return true;
  }
  return (
    status === 400 &&
    /content_policy_violation|content_filter|prohibited_content|safety\s+(?:policy|filter|system)|blocked.*safety/i.test(
      lower
    )
  );
}

export type RefusalMarkerName = 'BEDROCK_NOT_ALLOWED' | 'BEDROCK_NEEDS_SUPPORT' | 'BEDROCK_NO_CHANGE';
export type RefusalMarkerKind = 'not_allowed' | 'needs_support' | 'no_change';

const REASON_TO_KIND: Record<MarkerReason, RefusalMarkerKind> = {
  not_allowed: 'not_allowed',
  needs_support: 'needs_support',
  not_a_request: 'no_change',
};

const KIND_TO_MARKER: Record<RefusalMarkerKind, RefusalMarkerName> = {
  not_allowed: 'BEDROCK_NOT_ALLOWED',
  needs_support: 'BEDROCK_NEEDS_SUPPORT',
  no_change: 'BEDROCK_NO_CHANGE',
};

/** Same leading-wrapper and line-opening rules as contentRules.ts so streaming prefixes stay in step with findMarker. */
const STREAM_BEFORE_MARKER = /^\s*(?:```[a-z]*(?:\s|$))?[\s`*_"'#>]*/i;
const LINE_DECORATION = /^[^\p{L}]*/u;
const LONGER_WORD = /^_*[\p{L}\p{N}]/u;
const ABOUT_THE_WORD = /^[`*_"')\]]*\s+(?:is|are|was|were|means|stands|refers)(?![\p{L}\p{N}])/u;
const UNDECIDED = /^[`*_"')\]]*\s*[a-z]*\\?$/;
const UPDATED_PROMPT_OPEN_TAG = '<updated_prompt>';
const UPDATED_PROMPT_CLOSE_TAG = '</updated_prompt>';

function mapMarkerReason(
  reason: MarkerReason | null,
  allowedMarkers: readonly RefusalMarkerName[]
): RefusalMarkerKind | null {
  if (!reason) return null;
  const kind = REASON_TO_KIND[reason];
  return allowedMarkers.includes(KIND_TO_MARKER[kind]) ? kind : null;
}

export function matchRefusalMarker(
  rawText: string,
  allowedMarkers: readonly RefusalMarkerName[] = ['BEDROCK_NOT_ALLOWED', 'BEDROCK_NEEDS_SUPPORT', 'BEDROCK_NO_CHANGE'],
  userText = ''
): RefusalMarkerKind | null {
  if (!rawText) return null;
  const clean = rawText.replace(/^\uFEFF/, '');

  const direct = mapMarkerReason(findMarker(clean, userText), allowedMarkers);
  if (direct) return direct;

  // Desktop BYOK refine (and wrapped replies) may place the marker inside <updated_prompt>/<summary> tags or JSON.
  const candidates: string[] = [];
  const promptTag = clean.match(/<updated_prompt>([\s\S]*?)<\/updated_prompt>/i);
  const summaryTag = clean.match(/<summary>([\s\S]*?)<\/summary>/i);
  if (promptTag?.[1]) candidates.push(promptTag[1]);
  if (summaryTag?.[1]) candidates.push(summaryTag[1]);

  if (candidates.length === 0) {
    const trimmed = clean.trim();
    if (trimmed.startsWith('{') || trimmed.includes('"updatedMarkdown"')) {
      const extracted = extractRefineResult(clean, '', '');
      if (extracted.updatedMarkdown) candidates.push(extracted.updatedMarkdown);
      if (extracted.summary) candidates.push(extracted.summary);
    }
  }

  for (const part of candidates) {
    const trimmedPart = part.trim();
    if (!trimmedPart) continue;
    const reason = trimmedPart.includes('\n')
      ? findLineMarker(trimmedPart, userText)
      : findMarker(trimmedPart, userText);
    const inside = mapMarkerReason(reason, allowedMarkers);
    if (inside) return inside;
  }

  return null;
}

export function buildMarkerApiError(kind: RefusalMarkerKind): ApiError {
  if (kind === 'not_allowed') {
    return new ApiError(NOT_ALLOWED_MESSAGE, false, 'Bedrock Workspace', 422, {
      code: 'IDEA_NOT_ALLOWED',
      reason: 'not_allowed',
    });
  }
  if (kind === 'needs_support') {
    return new ApiError(NEEDS_SUPPORT_MESSAGE, false, 'Bedrock Workspace', 422, {
      code: 'IDEA_NEEDS_SUPPORT',
      reason: 'needs_support',
    });
  }
  return new ApiError(INSTRUCTION_GATE_MESSAGE, false, 'Bedrock Workspace', 422, {
    code: 'IDEA_NEEDS_DETAIL',
    reason: 'no_change',
  });
}

function unescaped(text: string): string {
  return text.replace(/\\_/g, '_');
}

function plainUpper(text: string): string {
  return unescaped(text).toUpperCase();
}

function openingMarker(line: string, names: readonly RefusalMarkerName[]) {
  const rest = unescaped(line).replace(LINE_DECORATION, '');
  const name = names.find((n) => rest.toUpperCase().startsWith(n));
  return name ? { name, behind: rest.slice(name.length) } : null;
}

function lineMarker(line: string, names: readonly RefusalMarkerName[]): RefusalMarkerKind | null {
  const found = openingMarker(line, names);
  if (!found || LONGER_WORD.test(found.behind) || ABOUT_THE_WORD.test(found.behind)) {
    return null;
  }
  if (found.name === 'BEDROCK_NOT_ALLOWED') return 'not_allowed';
  if (found.name === 'BEDROCK_NEEDS_SUPPORT') return 'needs_support';
  return 'no_change';
}

function couldBecomeMarker(line: string, names: readonly RefusalMarkerName[]): boolean {
  const found = openingMarker(line, names);
  if (found) return UNDECIDED.test(found.behind);
  const rest = plainUpper(line).replace(LINE_DECORATION, '').replace(/\\$/, '');
  return names.some((name) => name.startsWith(rest));
}

/**
 * Buffers initial streaming chunks (or leading <updated_prompt> tag) and any line start that could become
 * a Bedrock refusal marker recognized by matchRefusalMarker/findMarker. Once a line diverges, flushes immediately.
 */
export function createMarkerStreamGuard(
  onToken: ((token: string) => void | Promise<void>) | undefined,
  allowedMarkers: readonly RefusalMarkerName[] = ['BEDROCK_NOT_ALLOWED', 'BEDROCK_NEEDS_SUPPORT'],
  userText = ''
) {
  const plainUser = plainUpper(userText);
  const foreignAllowed = allowedMarkers.filter((name) => !plainUser.includes(name));
  let buffer = '';
  let started = false;
  let lineStart = true;
  let stoppedReason: RefusalMarkerKind | null = null;

  const push = async (chunk: string) => {
    if (!chunk || stoppedReason !== null) return;
    buffer += chunk;

    if (!started) {
      const clean = buffer.replace(/^\uFEFF/, '');
      const trimmed = clean.trimStart();
      if (
        trimmed.length > 0 &&
        trimmed.length < UPDATED_PROMPT_OPEN_TAG.length &&
        UPDATED_PROMPT_OPEN_TAG.startsWith(trimmed.toLowerCase())
      ) {
        return;
      }
      if (trimmed.toLowerCase().startsWith(UPDATED_PROMPT_OPEN_TAG)) {
        const afterOpen = trimmed.slice(UPDATED_PROMPT_OPEN_TAG.length);
        const closeIdx = afterOpen.toLowerCase().indexOf(UPDATED_PROMPT_CLOSE_TAG);
        if (closeIdx < 0) {
          return;
        }
        const matchedTag = matchRefusalMarker(trimmed, allowedMarkers, userText);
        if (matchedTag) {
          stoppedReason = matchedTag;
          buffer = '';
          return;
        }
        started = true;
      } else {
        const rest = clean.replace(STREAM_BEFORE_MARKER, '').toUpperCase();
        if (
          allowedMarkers.some((m) => m.startsWith(rest)) ||
          mapMarkerReason(readMarker(clean), allowedMarkers) !== null
        ) {
          return;
        }
        started = true;
      }
    }

    let out = '';
    while (buffer) {
      const end = buffer.indexOf('\n') + 1;
      const line = end ? buffer.slice(0, end) : buffer;
      if (lineStart) {
        const waiting = !end && couldBecomeMarker(line, foreignAllowed);
        const lineHit = !waiting ? lineMarker(line, foreignAllowed) : null;
        if (lineHit) {
          stoppedReason = lineHit;
          buffer = '';
          break;
        }
        if (waiting) break;
      }
      out += line;
      buffer = buffer.slice(line.length);
      lineStart = end > 0;
    }

    if (onToken && out) await onToken(out);
  };

  const finish = async (): Promise<RefusalMarkerKind | null> => {
    if (stoppedReason !== null) {
      buffer = '';
      return stoppedReason;
    }
    if (buffer) {
      const matched = matchRefusalMarker(buffer, allowedMarkers, userText);
      if (matched) {
        buffer = '';
        return matched;
      }
      const out = buffer;
      buffer = '';
      if (onToken && out) await onToken(out);
    }
    return null;
  };

  return { push, finish };
}

export function parseApiErrorResponse(provider: string, status: number, rawText: string): ApiError {
  if (isSafetyBlockHttpError(status, rawText)) {
    return providerSafetyBlockError(provider);
  }

  let message = rawText;
  let isKeyError = status === 401 || status === 403;

  try {
    const json = JSON.parse(rawText);
    if (json?.error?.message) {
      message = json.error.message;
    } else if (json?.message) {
      message = json.message;
    }

    const reason = json?.error?.details?.[0]?.reason || json?.error?.code || json?.error?.status || '';
    const fullJsonStr = JSON.stringify(json).toLowerCase();

    if (
      reason === 'API_KEY_INVALID' ||
      fullJsonStr.includes('api_key_invalid') ||
      fullJsonStr.includes('api key not valid') ||
      fullJsonStr.includes('invalid api key') ||
      fullJsonStr.includes('incorrect api key') ||
      fullJsonStr.includes('invalid_api_key') ||
      fullJsonStr.includes('unauthorized') ||
      fullJsonStr.includes('authentication') ||
      fullJsonStr.includes('permission denied')
    ) {
      isKeyError = true;
    }
  } catch {
    const lower = rawText.toLowerCase();
    if (
      lower.includes('api_key_invalid') ||
      lower.includes('api key not valid') ||
      lower.includes('invalid api key') ||
      lower.includes('incorrect api key') ||
      lower.includes('invalid_api_key')
    ) {
      isKeyError = true;
    }
  }

  if (isKeyError) {
    return new ApiError(
      `Your ${provider} API key is invalid or not active. Please update your API key to continue.`,
      true,
      provider,
      status
    );
  }

  return new ApiError(`${provider} Error (${status}): ${message}`, false, provider, status);
}

const STORAGE_KEY_API_KEYS = 'bedrock_api_keys';

function getEnvVar(key: string): string {
  try {
    if (typeof import.meta !== 'undefined' && (import.meta as any)?.env?.[key]) {
      return (import.meta as any).env[key];
    }
  } catch {}
  try {
    const proc = (globalThis as any)?.process;
    if (proc?.env?.[key]) {
      return proc.env[key] as string;
    }
  } catch {}
  return '';
}

export function getActiveApiKeys() {
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEY_API_KEYS) : null;
    const parsed = raw ? JSON.parse(raw) : {};

    // In the desktop app, strictly require user-configured BYOK keys without silent env fallback
    if (isDesktopApp()) {
      return {
        geminiKey: (parsed.geminiKey || '').trim(),
        groqKey: (parsed.groqKey || '').trim(),
        openAiKey: (parsed.openAiKey || '').trim(),
        anthropicKey: (parsed.anthropicKey || '').trim(),
        openRouterKey: (parsed.openRouterKey || '').trim(),
        huggingFaceKey: (parsed.huggingFaceKey || '').trim(),
        perplexityKey: (parsed.perplexityKey || '').trim(),
        mistralKey: (parsed.mistralKey || '').trim(),
        cohereKey: (parsed.cohereKey || '').trim(),
        xaiKey: (parsed.xaiKey || '').trim(),
        deepSeekKey: (parsed.deepSeekKey || '').trim(),
        // Settings saves the Ollama address as ollamaHost (older builds: ollamaEndpoint)
        ollamaEndpoint: (parsed.ollamaHost || parsed.ollamaEndpoint || 'http://localhost:11434').trim(),
      };
    }

    return {
      geminiKey: (parsed.geminiKey || getEnvVar('VITE_GEMINI_API_KEY')).trim(),
      groqKey: (parsed.groqKey || getEnvVar('VITE_GROQ_API_KEY')).trim(),
      openAiKey: (parsed.openAiKey || getEnvVar('VITE_OPENAI_API_KEY')).trim(),
      anthropicKey: (parsed.anthropicKey || getEnvVar('VITE_ANTHROPIC_API_KEY')).trim(),
      openRouterKey: (parsed.openRouterKey || getEnvVar('VITE_OPENROUTER_API_KEY')).trim(),
      huggingFaceKey: (parsed.huggingFaceKey || getEnvVar('VITE_HUGGINGFACE_API_KEY')).trim(),
      perplexityKey: (parsed.perplexityKey || getEnvVar('VITE_PERPLEXITY_API_KEY')).trim(),
      mistralKey: (parsed.mistralKey || getEnvVar('VITE_MISTRAL_API_KEY')).trim(),
      cohereKey: (parsed.cohereKey || getEnvVar('VITE_COHERE_API_KEY')).trim(),
      xaiKey: (parsed.xaiKey || getEnvVar('VITE_XAI_API_KEY')).trim(),
      deepSeekKey: (parsed.deepSeekKey || '').trim(),
      ollamaEndpoint: (parsed.ollamaHost || parsed.ollamaEndpoint || 'http://localhost:11434').trim(),
    };
  } catch {
    if (isDesktopApp()) {
      return {
        geminiKey: '',
        groqKey: '',
        openAiKey: '',
        anthropicKey: '',
        openRouterKey: '',
        huggingFaceKey: '',
        perplexityKey: '',
        mistralKey: '',
        cohereKey: '',
        xaiKey: '',
        deepSeekKey: '',
        ollamaEndpoint: 'http://localhost:11434',
      };
    }
    return {
      geminiKey: getEnvVar('VITE_GEMINI_API_KEY').trim(),
      groqKey: getEnvVar('VITE_GROQ_API_KEY').trim(),
      openAiKey: getEnvVar('VITE_OPENAI_API_KEY').trim(),
      anthropicKey: getEnvVar('VITE_ANTHROPIC_API_KEY').trim(),
      openRouterKey: getEnvVar('VITE_OPENROUTER_API_KEY').trim(),
      huggingFaceKey: getEnvVar('VITE_HUGGINGFACE_API_KEY').trim(),
      perplexityKey: getEnvVar('VITE_PERPLEXITY_API_KEY').trim(),
      mistralKey: getEnvVar('VITE_MISTRAL_API_KEY').trim(),
      cohereKey: getEnvVar('VITE_COHERE_API_KEY').trim(),
      xaiKey: getEnvVar('VITE_XAI_API_KEY').trim(),
      deepSeekKey: '',
      ollamaEndpoint: 'http://localhost:11434',
    };
  }
}

// Resilient Gemini Direct Client with Streaming Support
export async function callGemini(
  prompt: string,
  systemInstruction?: string,
  apiKey?: string,
  targetModel?: string,
  temperature?: number,
  onToken?: (token: string) => void
): Promise<string> {
  const modelSettings = getActiveModelSettings();
  checkTokenBudgetGuard(modelSettings.maxOutputTokens);

  const key = apiKey || getActiveApiKeys().geminiKey;
  if (!key) {
    throw new ApiError('Google Gemini API Key is required.', true, 'Google Gemini', 401);
  }

  const effectiveTemp = temperature !== undefined ? temperature : modelSettings.temperature;
  const maxOutputTokens = modelSettings.maxOutputTokens || 4096;
  const topP = modelSettings.topP ?? 0.95;
  const strictJsonMode = modelSettings.strictJsonMode || false;
  const pacedOnToken = onToken ? createStreamingPacer(modelSettings.streamSpeed, onToken) : undefined;

  const modelsToTry = targetModel
    ? [targetModel, 'gemini-3.5-flash-lite', 'gemini-flash-latest', 'gemini-3.8-flash']
    : ['gemini-3.5-flash-lite', 'gemini-flash-latest', 'gemini-3.8-flash', 'gemini-3.5-flash'];

  const uniqueModels = Array.from(new Set(modelsToTry));
  let lastError: Error | null = null;
  const isStreaming = typeof pacedOnToken === 'function';

  for (const model of uniqueModels) {
    try {
      // The key goes in a header, never in the URL: URLs end up in browser history, proxies and crash-report breadcrumbs
      const endpoint = isStreaming ? 'streamGenerateContent?alt=sse' : 'generateContent';
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:${endpoint}`;
      const body: any = {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: effectiveTemp,
          maxOutputTokens,
          topP,
          ...(strictJsonMode ? { responseMimeType: 'application/json' } : {}),
        },
      };
      if (systemInstruction) {
        body.systemInstruction = { parts: [{ text: systemInstruction }] };
      }

      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(body),
      });

      if (response.ok) {
        if (isStreaming && response.body) {
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let accumulated = '';
          let buffer = '';

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';

            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed || !trimmed.startsWith('data: ')) continue;
              const dataStr = trimmed.slice(6);
              if (dataStr === '[DONE]') continue;
              let json: any;
              try {
                json = JSON.parse(dataStr);
              } catch {
                continue;
              }
              if (detectGeminiSafetyBlock(json)) {
                throw providerSafetyBlockError('Google Gemini');
              }
              const chunk = json.candidates?.[0]?.content?.parts?.[0]?.text || '';
              if (chunk) {
                accumulated += chunk;
                if (pacedOnToken) await pacedOnToken(chunk);
              }
            }
          }
          if (accumulated) {
            const totalTokens = Math.max(1, Math.round((prompt.length + accumulated.length) / 4));
            recordTokenUsage(totalTokens);
            return accumulated;
          }
          throw new ApiError('Empty response from Google Gemini', false, 'Google Gemini', response.status);
        }

        const data = await response.json();
        if (detectGeminiSafetyBlock(data)) {
          throw providerSafetyBlockError('Google Gemini');
        }
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) {
          const totalTokens = Math.max(1, Math.round((prompt.length + text.length) / 4));
          recordTokenUsage(totalTokens);
          return text;
        }
        throw new ApiError('Empty response from Google Gemini', false, 'Google Gemini', response.status);
      }

      const errText = await response.text();
      const parsedErr = parseApiErrorResponse('Google Gemini', response.status, errText);
      if (parsedErr.isApiKeyError || isRefusalError(parsedErr)) {
        throw parsedErr;
      }
      lastError = parsedErr;
      console.warn(`[Gemini] Model ${model} failed (${response.status}), trying next fallback...`);
    } catch (err: any) {
      if (err.isApiKeyError || isRefusalError(err)) throw err;
      lastError = err;
    }
  }

  throw lastError || new ApiError('Failed to generate response from Google Gemini', false, 'Google Gemini');
}

// Resilient Groq Direct Client with Streaming Support & Official Model Targets
export async function callGroq(
  prompt: string,
  systemPrompt?: string,
  apiKey?: string,
  targetModel?: string,
  temperature?: number,
  onToken?: (token: string) => void
): Promise<string> {
  const modelSettings = getActiveModelSettings();
  checkTokenBudgetGuard(modelSettings.maxOutputTokens);

  const key = apiKey || getActiveApiKeys().groqKey;
  if (!key) {
    throw new ApiError('Groq API Key is required.', true, 'Groq', 401);
  }

  const effectiveTemp = temperature !== undefined ? temperature : modelSettings.temperature;
  const maxOutputTokens = modelSettings.maxOutputTokens || 4096;
  const topP = modelSettings.topP ?? 0.95;
  const strictJsonMode = modelSettings.strictJsonMode || false;
  const pacedOnToken = onToken ? createStreamingPacer(modelSettings.streamSpeed, onToken) : undefined;

  // Current Groq production models. A retired model the caller still names is swapped for its replacement.
  const requested = replaceRetiredModel(targetModel);
  const modelsToTry = requested && requested !== GROQ_MAIN_MODEL && requested !== GROQ_FAST_MODEL
    ? [requested, GROQ_MAIN_MODEL, GROQ_FAST_MODEL]
    : [GROQ_MAIN_MODEL, GROQ_FAST_MODEL];

  const uniqueModels = Array.from(new Set(modelsToTry));
  let lastError: Error | null = null;
  const isStreaming = typeof pacedOnToken === 'function';

  for (const model of uniqueModels) {
    try {
      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages: [
            ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
            { role: 'user', content: prompt },
          ],
          temperature: effectiveTemp,
          ...groqModelExtras(model, maxOutputTokens),
          top_p: topP,
          stream: isStreaming,
          ...(strictJsonMode ? { response_format: { type: 'json_object' } } : {}),
        }),
      });

      if (response.ok) {
        if (isStreaming && response.body) {
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let accumulated = '';
          let buffer = '';

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';

            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed || !trimmed.startsWith('data: ')) continue;
              const dataStr = trimmed.slice(6);
              if (dataStr === '[DONE]') continue;
              let json: any;
              try {
                json = JSON.parse(dataStr);
              } catch {
                continue;
              }
              if (detectOpenAiSafetyBlock(json)) {
                throw providerSafetyBlockError('Groq');
              }
              const chunk = json.choices?.[0]?.delta?.content || '';
              if (chunk) {
                accumulated += chunk;
                if (pacedOnToken) await pacedOnToken(chunk);
              }
            }
          }
          if (accumulated) {
            const totalTokens = Math.max(1, Math.round((prompt.length + accumulated.length) / 4));
            recordTokenUsage(totalTokens);
            return accumulated;
          }
          throw new ApiError('Empty response from Groq', false, 'Groq', response.status);
        }

        const data = await response.json();
        if (detectOpenAiSafetyBlock(data)) {
          throw providerSafetyBlockError('Groq');
        }
        const text = data.choices?.[0]?.message?.content;
        if (text) {
          const totalTokens = Math.max(1, Math.round((prompt.length + text.length) / 4));
          recordTokenUsage(totalTokens);
          return text;
        }
        throw new ApiError('Empty response from Groq', false, 'Groq', response.status);
      }

      const errText = await response.text();
      const parsedErr = parseApiErrorResponse('Groq', response.status, errText);
      if (parsedErr.isApiKeyError || isRefusalError(parsedErr)) {
        throw parsedErr;
      }
      lastError = parsedErr;
      console.warn(`[Groq] Model ${model} failed (${response.status}), trying next fallback...`);
    } catch (err: any) {
      if (err.isApiKeyError || isRefusalError(err)) throw err;
      lastError = err;
    }
  }

  throw lastError || new ApiError('Failed to generate response from Groq', false, 'Groq');
}

// Resilient OpenAI Direct Client with Streaming Support
export async function callOpenAi(
  prompt: string,
  systemPrompt?: string,
  apiKey?: string,
  targetModel = 'gpt-4o',
  temperature?: number,
  onToken?: (token: string) => void
): Promise<string> {
  const modelSettings = getActiveModelSettings();
  checkTokenBudgetGuard(modelSettings.maxOutputTokens);

  const key = apiKey || getActiveApiKeys().openAiKey;
  if (!key) {
    throw new ApiError('OpenAI API Key is required.', true, 'OpenAI', 401);
  }

  const effectiveTemp = temperature !== undefined ? temperature : modelSettings.temperature;
  const maxOutputTokens = modelSettings.maxOutputTokens || 4096;
  const topP = modelSettings.topP ?? 0.95;
  const strictJsonMode = modelSettings.strictJsonMode || false;
  const pacedOnToken = onToken ? createStreamingPacer(modelSettings.streamSpeed, onToken) : undefined;

  const models = [targetModel, 'gpt-4o-mini', 'gpt-4o'];
  const uniqueModels = Array.from(new Set(models));
  let lastError: Error | null = null;
  const isStreaming = typeof pacedOnToken === 'function';

  for (const model of uniqueModels) {
    try {
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages: [
            ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
            { role: 'user', content: prompt },
          ],
          temperature: effectiveTemp,
          max_tokens: maxOutputTokens,
          top_p: topP,
          stream: isStreaming,
          ...(strictJsonMode ? { response_format: { type: 'json_object' } } : {}),
        }),
      });

      if (response.ok) {
        if (isStreaming && response.body) {
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let accumulated = '';
          let buffer = '';

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';

            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed || !trimmed.startsWith('data: ')) continue;
              const dataStr = trimmed.slice(6);
              if (dataStr === '[DONE]') continue;
              let json: any;
              try {
                json = JSON.parse(dataStr);
              } catch {
                continue;
              }
              if (detectOpenAiSafetyBlock(json)) {
                throw providerSafetyBlockError('OpenAI');
              }
              const chunk = json.choices?.[0]?.delta?.content || '';
              if (chunk) {
                accumulated += chunk;
                if (pacedOnToken) await pacedOnToken(chunk);
              }
            }
          }
          if (accumulated) {
            const totalTokens = Math.max(1, Math.round((prompt.length + accumulated.length) / 4));
            recordTokenUsage(totalTokens);
            return accumulated;
          }
          throw new ApiError('Empty response from OpenAI', false, 'OpenAI', response.status);
        }

        const data = await response.json();
        if (detectOpenAiSafetyBlock(data)) {
          throw providerSafetyBlockError('OpenAI');
        }
        const text = data.choices?.[0]?.message?.content;
        if (text) {
          const totalTokens = Math.max(1, Math.round((prompt.length + text.length) / 4));
          recordTokenUsage(totalTokens);
          return text;
        }
        throw new ApiError('Empty response from OpenAI', false, 'OpenAI', response.status);
      }

      const errText = await response.text();
      const parsedErr = parseApiErrorResponse('OpenAI', response.status, errText);
      if (parsedErr.isApiKeyError || isRefusalError(parsedErr)) throw parsedErr;
      lastError = parsedErr;
    } catch (err: any) {
      if (err.isApiKeyError || isRefusalError(err)) throw err;
      lastError = err;
    }
  }

  throw lastError || new ApiError('Failed to generate response from OpenAI', false, 'OpenAI');
}

// Resilient OpenRouter Direct Client
export async function callOpenRouter(
  prompt: string,
  systemPrompt?: string,
  apiKey?: string,
  targetModel = 'openai/gpt-4o-mini',
  temperature?: number
): Promise<string> {
  const modelSettings = getActiveModelSettings();
  checkTokenBudgetGuard(modelSettings.maxOutputTokens);

  const key = apiKey || getActiveApiKeys().openRouterKey;
  if (!key) {
    throw new ApiError('OpenRouter API Key is required.', true, 'OpenRouter', 401);
  }

  const effectiveTemp = temperature !== undefined ? temperature : modelSettings.temperature;
  const maxOutputTokens = modelSettings.maxOutputTokens || 4096;
  const topP = modelSettings.topP ?? 0.95;
  const strictJsonMode = modelSettings.strictJsonMode || false;

  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://bedrock.app',
      'X-Title': 'Bedrock Studio',
    },
    body: JSON.stringify({
      model: targetModel,
      messages: [
        ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
        { role: 'user', content: prompt },
      ],
      temperature: effectiveTemp,
      max_tokens: maxOutputTokens,
      top_p: topP,
      ...(strictJsonMode ? { response_format: { type: 'json_object' } } : {}),
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw parseApiErrorResponse('OpenRouter', response.status, errText);
  }

  const data = await response.json();
  if (detectOpenAiSafetyBlock(data)) {
    throw providerSafetyBlockError('OpenRouter');
  }
  const text = data.choices?.[0]?.message?.content || '';
  if (text) {
    const totalTokens = Math.max(1, Math.round((prompt.length + text.length) / 4));
    recordTokenUsage(totalTokens);
  }
  return text;
}


// Universal Client AI Dispatcher with Per-Model Tuning & Streaming Support
export async function callClientAi(
  userPrompt: string,
  systemPrompt?: string,
  options?: {
    preferredProvider?: 'gemini' | 'groq' | 'openai' | 'openrouter' | 'huggingface';
    preferredModel?: string;
    temperature?: number;
    onToken?: (token: string) => void;
    purpose?: LLMPurpose;
    fewShotExamples?: FewShotExample[];
    extraWordingOverride?: string;
    targetType?: string;
    userIdea?: string;
    validateAndRetry?: boolean;
    force?: boolean;
  }
): Promise<string> {
  const model = options?.preferredModel || 'auto';
  return await callLLM(userPrompt, model, options?.purpose || 'general', {
    systemPrompt,
    temperature: options?.temperature,
    onToken: options?.onToken,
    preferredProvider: options?.preferredProvider,
    fewShotExamples: options?.fewShotExamples,
    extraWordingOverride: options?.extraWordingOverride,
    targetType: options?.targetType,
    userIdea: options?.userIdea,
    validateAndRetry: options?.validateAndRetry,
    force: options?.force,
  });
}

function getFallbackQuestions(targetType: IdeaPayload['targetType'], ideaText = ''): Question[] {
  const profile = getUseCaseProfile(targetType);
  return fallbackQuestionsFor(ideaText, profile) as Question[];
}

const IDEA_GATE_EXAMPLES: Record<UseCaseProfileId, [string, string, string]> = {
  coding_agent: [
    'A booking site for my hair salon',
    'A to-do app with reminders for my team',
    'A script that renames my photos by date',
  ],
  image_generation: [
    'A logo for my cafe',
    'A poster of a lighthouse in a storm',
    'A product photo of a leather bag',
  ],
  video_generation: [
    'A 10-second clip of rain on a neon street',
    'A product video for my running shoes',
    'A drone flight over a mountain lake',
  ],
  writing: [
    'A blog post about working from home',
    "A speech for my sister's wedding",
    'A newsletter about local food',
  ],
  freelance_brief: [
    'A contract for designing a restaurant logo',
    'A brief for a 5-page company website',
    'An agreement for writing 10 blog articles',
  ],
  hackathon_pitch: [
    'A pitch for an app that reduces food waste',
    'A hackathon demo that helps nurses plan shifts',
    'An investor pitch for my bike repair service',
  ],
  no_code: [
    'A membership app for my gym in Bubble',
    'A client portal without writing code',
    'An app to track orders for my bakery',
  ],
};

function buildLocalNeedsDetail(
  reason: InputGateReason | Exclude<QuestionIntent, 'request'> | 'no_change',
  targetType: TargetTypeOption
): NeedsDetailResult {
  const key = roleKey(targetType);
  if (reason === 'not_allowed') {
    return {
      status: 'needs_detail',
      reason: 'not_allowed',
      message: NOT_ALLOWED_MESSAGE,
      examples: [],
      canOverride: false,
    };
  }
  if (reason === 'needs_support') {
    return {
      status: 'needs_detail',
      reason: 'needs_support',
      message: NEEDS_SUPPORT_MESSAGE,
      examples: [],
      canOverride: false,
    };
  }
  const message =
    reason === 'off_topic'
      ? OFF_TOPIC_MESSAGE
      : reason === 'no_change'
        ? INSTRUCTION_GATE_MESSAGE
        : IDEA_GATE_MESSAGE;
  return {
    status: 'needs_detail',
    reason,
    message,
    examples: IDEA_GATE_EXAMPLES[key] || IDEA_GATE_EXAMPLES.coding_agent,
    // Only the model's opinion on off-topic/small-talk text can be overruled; the fixed gate and safety/support refusals cannot.
    canOverride: reason === 'not_a_request' || reason === 'off_topic',
  };
}

function needsDetailApiError(message = IDEA_GATE_MESSAGE, reason = 'not_a_request'): ApiError {
  const code = refusalCodeFromReason(reason);
  return new ApiError(message, false, 'Bedrock Cloud', 422, { code, reason });
}

export async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const clerk = (window as any).Clerk;
    if (clerk?.session) {
      const token = await clerk.session.getToken();
      if (token) headers['Authorization'] = `Bearer ${token}`;
    }
    if (!headers['Authorization'] && typeof localStorage !== 'undefined') {
      const stored = localStorage.getItem('bedrock_token') || localStorage.getItem('bedrock_auth_token');
      if (stored) headers['Authorization'] = `Bearer ${stored}`;
    }
  } catch {
    // ignore
  }
  return headers;
}

/** The error for a 429 from the Bedrock server, using the server's own (accurate) message and code. */
async function quotaApiError(response: Response): Promise<ApiError> {
  const info = await parseQuotaResponse(response);
  const err = new ApiError(info.message, false, 'Bedrock Cloud', 429);
  (err as any).code = info.code;
  (err as any).showUpgrade = info.showUpgrade;
  return err;
}

/** Seconds to wait when the Bedrock server answered 503 "AI providers busy" (see api/_lib/aiHttp.ts), else null. */
export async function readServerBusySeconds(response: Response): Promise<number | null> {
  if (response.status !== 503) return null;
  const body = await response.clone().json().catch(() => ({}));
  const fromBody = Number(body?.retryAfterSeconds);
  const fromHeader = Number(response.headers.get('Retry-After'));
  const seconds = fromBody > 0 ? fromBody : fromHeader > 0 ? fromHeader : 15;
  return Math.min(Math.round(seconds), 300);
}

/** Shown instead of the "no API key" message when the only reason we failed is a busy server. */
export function serverBusyError(seconds: number): ApiError {
  const err = new ApiError(
    `Bedrock is busy right now. Please try again in ${seconds} seconds.`,
    false,
    'Bedrock Cloud',
    503
  );
  (err as any).code = 'AI_BUSY';
  (err as any).retryAfterSeconds = seconds;
  return err;
}

/** Used when the server could not be reached or answered with an error that has no usable message. Not a usage limit. */
export function serverUnavailableError(): ApiError {
  const err = new ApiError(
    "Bedrock couldn't complete that request right now. Please try again in a moment.",
    false,
    'Bedrock Cloud',
    503
  );
  (err as any).code = 'SERVER_UNAVAILABLE';
  return err;
}

/** Converts a JSON server failure payload (HTTP error or SSE error event) into an ApiError preserving message/code/reason. */
export function buildServerErrorFromPayload(
  body: Record<string, any> | null | undefined,
  status = 500,
  retryAfterHeader?: number
): ApiError {
  const code = typeof body?.code === 'string' && body.code ? body.code : undefined;
  const retryRaw = Number(body?.retryAfterSeconds) || Number(retryAfterHeader) || 0;
  const retrySeconds = retryRaw > 0 ? Math.min(Math.round(retryRaw), 300) : undefined;

  if (status === 503 || code === 'RATE_LIMITER_UNAVAILABLE' || code === 'AI_ALL_PROVIDERS_FAILED' || code === 'AI_DEADLINE_EXCEEDED') {
    const seconds = retrySeconds ?? 15;
    if (code === 'RATE_LIMITER_UNAVAILABLE') {
      const err = new ApiError(
        `Bedrock is briefly unavailable. Please try again in ${seconds} seconds.`,
        false,
        'Bedrock Cloud',
        503,
        { code: 'RATE_LIMITER_UNAVAILABLE' }
      );
      (err as any).retryAfterSeconds = seconds;
      return err;
    }
    return serverBusyError(seconds);
  }

  const rawReason = typeof body?.reason === 'string' && body.reason.trim() ? body.reason.trim() : undefined;
  const isRefusal = status === 422 || (code !== undefined && REFUSAL_CODES.has(code));
  const effectiveStatus = isRefusal ? 422 : status;
  const reason = rawReason || (isRefusal ? reasonFromRefusalCode(code) : undefined);

  const rawMessage =
    typeof body?.message === 'string' && body.message.trim()
      ? body.message.trim()
      : typeof body?.error === 'string' && body.error.trim()
        ? body.error.trim()
        : '';

  const fallbackMessage =
    effectiveStatus === 401
      ? 'Please sign in to run prompts on Bedrock.'
      : "Bedrock couldn't complete that request right now. Please try again in a moment.";

  const err = new ApiError(rawMessage || fallbackMessage, false, 'Bedrock Cloud', effectiveStatus, {
    code: code || (effectiveStatus >= 500 ? 'SERVER_ERROR' : 'REQUEST_FAILED'),
    ...(reason ? { reason } : {}),
  });
  if (retrySeconds !== undefined) (err as any).retryAfterSeconds = retrySeconds;
  return err;
}

/** Parses an HTTP error response from a Bedrock `/api/*` endpoint without consuming the original body stream. */
export async function readStructuredServerError(response: Response): Promise<ApiError> {
  if (response.status === 429) {
    return await quotaApiError(response);
  }
  const readable = typeof (response as any)?.clone === 'function' ? response.clone() : response;
  const body = await readable.json().catch(() => null);
  const headerRetry = Number(response.headers?.get?.('Retry-After')) || undefined;
  return buildServerErrorFromPayload(body, response.status, headerRetry);
}

export const generateQuestions = async (
  payload: IdeaPayload,
  options?: GenerateQuestionsOptions
): Promise<GenerateQuestionsResult> => {
  let serverBusyErrorResult: ApiError | null = null;
  const requestBody: Record<string, unknown> = {
    ideaText: payload.ideaText,
    targetType: payload.targetType,
    responseVersion: 2,
  };
  if (options?.force === true) {
    requestBody.force = true;
  }

  // 1. Try secure server-side generation first
  try {
    const authHeaders = await getAuthHeaders();
    const response = await fetch('/api/ai/generate-questions', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(requestBody),
    });

    if (response.ok) {
      const data = await response.json();

      // Check status BEFORE normalizeQuestions so a refusal object is never coerced into a broken question card.
      if (data && !Array.isArray(data) && typeof data === 'object' && data.status === 'needs_detail') {
        return {
          status: 'needs_detail',
          reason: typeof data.reason === 'string' && data.reason.trim() ? data.reason.trim() : 'not_a_request',
          message:
            typeof data.message === 'string' && data.message.trim()
              ? data.message.trim()
              : 'Tell Bedrock what you want to make, and it will ask the right questions.',
          examples: Array.isArray(data.examples) ? data.examples.map(String).filter(Boolean) : [],
          canOverride: data.canOverride === true,
        };
      }

      if (data && !Array.isArray(data) && typeof data === 'object' && data.status === 'questions') {
        const clarity: QuestionClarity =
          data.clarity === 'partial' || data.clarity === 'clear' ? data.clarity : 'vague';
        const rawQuestions = Array.isArray(data.questions) ? data.questions : [];
        const normalized = normalizeQuestions(rawQuestions);
        if (normalized.length > 0 || clarity === 'clear') {
          const suggestedProfile =
            typeof data.suggestedProfile === 'string' && data.suggestedProfile.trim()
              ? data.suggestedProfile.trim()
              : undefined;
          const understanding = readUnderstanding(data.understanding);
          return {
            status: 'questions',
            clarity,
            questions: normalized,
            ...(suggestedProfile ? { suggestedProfile } : {}),
            ...(understanding ? { understanding } : {}),
          };
        }
      } else if (Array.isArray(data)) {
        // Backward compatibility: older server payloads return a plain array of questions.
        const normalized = normalizeQuestions(data);
        if (normalized.length > 0) {
          return {
            status: 'questions',
            clarity: 'vague',
            questions: normalized,
          };
        }
      }
    } else if (response.status === 429) {
      throw await quotaApiError(response);
    } else if (response.status === 422) {
      throw await readStructuredServerError(response);
    } else if (response.status === 503) {
      serverBusyErrorResult = await readStructuredServerError(response);
    } else {
      const err = await readStructuredServerError(response);
      if (isRefusalError(err)) throw err;
    }
  } catch (backendErr: any) {
    if (
      backendErr?.code === 'FREE_TIER_QUOTA_EXCEEDED' ||
      backendErr?.statusCode === 429 ||
      isRefusalError(backendErr)
    ) {
      throw backendErr;
    }
    console.warn('[Bedrock] Server generation not available, falling back:', backendErr);
  }

  // Always run the fixed local gate before any provider call or built-in fallback questions,
  // even when "Continue anyway" (`force: true`) is set or when the server is unreachable.
  const localGate = checkIdeaInput(payload.ideaText);
  if (!localGate.ok) {
    return buildLocalNeedsDetail(localGate.reason, payload.targetType);
  }

  // 2. Client fallback if client keys configured (Strictly Desktop App only)
  if (isDesktopApp()) {
    const keys = getActiveApiKeys();
    const hasClientKey = Boolean(
      keys.geminiKey || keys.groqKey || keys.openAiKey || keys.openRouterKey || keys.huggingFaceKey
    );

    if (hasClientKey) {
      const profile = getUseCaseProfile(payload.targetType);
      const systemPrompt = [
        profile.questionPrompt,
        UNDERSTANDING_RULE,
        options?.force === true ? FORCED_REQUEST_RULE : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      const userPrompt = `Selected Profile: ${profile.name}\n\nProject Idea: ${payload.ideaText}`;

      try {
        const raw = await callClientAi(userPrompt, systemPrompt, {
          temperature: profile.temperature,
          purpose: 'questions',
          targetType: payload.targetType,
          userIdea: payload.ideaText,
          validateAndRetry: true,
          force: options?.force,
        });

        const reply = parseQuestionReply(raw);
        if (reply.intent === 'not_allowed' || reply.intent === 'needs_support') {
          return buildLocalNeedsDetail(reply.intent, payload.targetType);
        }
        if ((reply.intent === 'not_a_request' || reply.intent === 'off_topic') && options?.force !== true) {
          return buildLocalNeedsDetail(reply.intent, payload.targetType);
        }

        const QUESTION_COUNT: Record<QuestionReply['clarity'], { min: number; max: number }> = {
          vague: { min: 2, max: 4 },
          partial: { min: 1, max: 3 },
          clear: { min: 0, max: 1 },
        };
        const clarity: QuestionClarity = options?.force === true ? 'vague' : reply.clarity;
        const { min, max } = QUESTION_COUNT[clarity];
        let questions = normalizeQuestions(reply.questions).slice(0, max);

        const qCheck = validateQuestionsOutput(
          JSON.stringify({ intent: 'request', clarity, questions }),
          payload.targetType,
          payload.ideaText,
          options?.force === true ? { force: true } : undefined
        );
        if (clarity === 'clear' && !qCheck.isValid) {
          questions = [];
        } else if (!qCheck.isValid || questions.length < min) {
          throw new Error(
            `Questions failed validation (${qCheck.issues.map((i) => i.message).join('; ')})`
          );
        }

        const suggested = suggestProfile(payload.ideaText, payload.targetType);
        const suggestedProfile = suggested && suggested !== profile.id ? suggested : undefined;
        return {
          status: 'questions',
          clarity,
          questions,
          ...(suggestedProfile ? { suggestedProfile } : {}),
          ...(reply.understanding ? { understanding: reply.understanding } : {}),
        };
      } catch (err: any) {
        if (err?.isApiKeyError) {
          throw err;
        }
        if (isRefusalError(err)) {
          const refusedReason = (err?.reason || reasonFromRefusalCode(err?.code)) as Exclude<QuestionIntent, 'request'>;
          return buildLocalNeedsDetail(refusedReason, payload.targetType);
        }
        console.warn('[Bedrock] Direct question generation parse error, falling back to neutral/domain questions:', err);
        return {
          status: 'questions',
          clarity: 'vague',
          questions: getFallbackQuestions(payload.targetType, payload.ideaText),
        };
      }
    }

    if (serverBusyErrorResult) throw serverBusyErrorResult;
    throw new ApiError(
      'Please enter your Google Gemini or Groq API key in the app to start generating prompts.',
      true,
      'Bedrock Workspace',
      401
    );
  }

  // On the website, fallback to neutral/domain questions if backend had a temporary failure
  if (serverBusyErrorResult) throw serverBusyErrorResult;
  return {
    status: 'questions',
    clarity: 'vague',
    questions: getFallbackQuestions(payload.targetType, payload.ideaText),
  };
};

const VALID_QUALITY_STATUSES = new Set<QualityStatus>(['passed', 'improved', 'needs_attention']);

function parseQualityReport(raw: unknown): QualityReport | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.status !== 'string' || !VALID_QUALITY_STATUSES.has(r.status as QualityStatus)) return undefined;
  const issues: QualityIssue[] = Array.isArray(r.issues)
    ? r.issues
        .filter((i): i is Record<string, unknown> => Boolean(i && typeof i === 'object' && typeof (i as any).check === 'string'))
        .map((i) => ({
          check: i.check as QualityCheck,
          ...(typeof i.section === 'string' && i.section.trim() ? { section: i.section.trim() } : {}),
          ...(typeof i.questionId === 'string' && i.questionId.trim() ? { questionId: i.questionId.trim() } : {}),
        }))
    : [];
  return { status: r.status as QualityStatus, issues };
}

function parseAssumptionsList(raw: unknown): Assumption[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw
    .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === 'object' && typeof (a as any).text === 'string'))
    .map((a, idx) => ({
      id: typeof a.id === 'string' && a.id.trim() ? a.id.trim() : `a${idx + 1}`,
      text: String(a.text).trim().slice(0, 300),
    }))
    .filter((a) => a.text.length > 0);
}

export const synthesizePromptWithMeta = async (
  idea: IdeaPayload,
  answers: Answer[],
  questions: Question[],
  options?: SynthesizeOptions
): Promise<SynthesisResult> => {
  const onToken = options?.onToken;
  const keys = getActiveApiKeys();
  const hasClientKey = Boolean(
    keys.geminiKey || keys.groqKey || keys.openAiKey || keys.openRouterKey || keys.huggingFaceKey
  );

  const textOf = (a: Answer) =>
    Array.isArray(a.value) ? a.value.filter((v) => String(v).trim()).join(', ') : String(a.value || '').trim();
  const givenAnswers = answers.filter((a) => textOf(a));
  const openQuestions = [
    ...questions
      .filter((q) => q.questionText && !givenAnswers.some((a) => a.questionId === q.id))
      .map((q) => q.questionText),
    ...answers
      .filter((a) => !textOf(a) && !questions.some((q) => q.id === a.questionId))
      .map((a) => a.questionId),
  ];

  const understoodText = options?.understanding
    ? [options.understanding.goal, options.understanding.audience, options.understanding.result]
        .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
        .join('\n')
    : '';
  const understoodBlock = options?.understanding
    ? [
        options.understanding.goal ? `- Goal: ${options.understanding.goal}` : '',
        options.understanding.audience ? `- Audience: ${options.understanding.audience}` : '',
        options.understanding.result ? `- Result: ${options.understanding.result}` : '',
      ]
        .filter(Boolean)
        .join('\n')
    : '';

  const givenLines = givenAnswers
    .map((a) => `- ${questions.find((q) => q.id === a.questionId)?.questionText || a.questionId}: ${textOf(a)}`)
    .join('\n');
  const openLines = openQuestions.map((q) => `- ${q}`).join('\n');
  const answersText =
    (understoodBlock ? `\n\nConfirmed Understanding:\n${understoodBlock}` : '') +
    (givenLines ? `\n\nUser Answers to Clarifications:\n${givenLines}` : '') +
    (openLines ? `\n\nQuestions The User Left Open (decide these and list each under Assumptions):\n${openLines}` : '');

  const profile = getUseCaseProfile(idea.targetType);
  const requestedDepth = options?.depth ? readDepth(options.depth) : 'auto';
  const chosenDepth = chooseDepth(
    idea.ideaText,
    answers.map((a) => ({ value: a.value, options: questions.find((q) => q.id === a.questionId)?.options })),
    understoodText,
    requestedDepth
  );
  const systemPrompt = buildDocumentPrompt(idea.targetType, chosenDepth);
  const userPrompt = `Concept: ${idea.ideaText}${answersText}`;

  let serverError: ApiError | null = null;

  // 1. Try secure backend synthesis first
  try {
    const authHeaders = await getAuthHeaders();
    const isStreaming = typeof onToken === 'function';
    const rawTextValue = (idea as { rawText?: string }).rawText || idea.ideaText;
    const response = await fetch('/api/ai/synthesize', {
      method: 'POST',
      headers: {
        ...authHeaders,
        ...(isStreaming ? { Accept: 'text/event-stream' } : {}),
      },
      signal: options?.signal,
      body: JSON.stringify({
        idea: { ...idea, rawText: rawTextValue },
        answers,
        questions,
        stream: isStreaming,
        ...(options?.depth ? { depth: options.depth } : {}),
        ...(options?.understanding ? { understanding: options.understanding } : {}),
      }),
    });

    if (response.ok) {
      const contentType = response.headers.get('content-type') || '';
      if (isStreaming && contentType.includes('text/event-stream') && response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let accumulated = '';
        let finalEvent: Record<string, any> | null = null;
        let streamFailure: ApiError | null = null;
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed || !trimmed.startsWith('data: ')) continue;
            const dataStr = trimmed.slice(6);
            if (dataStr === '[DONE]') continue;
            let json: any;
            try {
              json = JSON.parse(dataStr);
            } catch {
              continue; // ignore parse errors on incomplete chunks
            }
            if (json.token && onToken) {
              accumulated += json.token;
              onToken(json.token);
            }
            if (json.phase === 'checking') {
              options?.onPhase?.('checking');
            }
            if (json.done) {
              finalEvent = json;
            }
            if (json.error || (json.code && !json.done)) {
              streamFailure = buildServerErrorFromPayload(json, json.retryAfterSeconds ? 503 : 500);
              if (isRefusalError(streamFailure)) {
                accumulated = '';
                options?.onStreamReset?.();
              }
            }
          }
        }
        const finalPromptText =
          finalEvent && typeof finalEvent.promptText === 'string' && finalEvent.promptText.trim()
            ? finalEvent.promptText
            : '';
        const resultText = finalPromptText || accumulated;
        if (resultText && !streamFailure) {
          const cleanText = sanitizePromptOutput(resultText);
          const quality = finalEvent ? parseQualityReport(finalEvent.quality) : undefined;
          const assumptions = finalEvent ? parseAssumptionsList(finalEvent.assumptions) : undefined;
          const depth =
            finalEvent && typeof finalEvent.depth === 'string' && (DEPTHS as readonly string[]).includes(finalEvent.depth)
              ? (finalEvent.depth as Depth)
              : undefined;
          return {
            promptText: cleanText,
            ...(finalEvent && typeof finalEvent.generationId === 'string' ? { generationId: finalEvent.generationId } : {}),
            ...(finalEvent && typeof finalEvent.promptVersion === 'string' ? { promptVersion: finalEvent.promptVersion } : {}),
            ...(depth ? { depth } : {}),
            ...(quality ? { quality } : {}),
            ...(assumptions !== undefined ? { assumptions } : {}),
            ...(finalEvent?.truncated === true ? { truncated: true } : {}),
            ...(finalEvent && typeof finalEvent.message === 'string' ? { message: finalEvent.message } : {}),
            ...(finalEvent && Array.isArray(finalEvent.missingSections) ? { missingSections: finalEvent.missingSections.map(String) } : {}),
            ...(finalEvent && Array.isArray(finalEvent.flaggedTerms) ? { flaggedTerms: finalEvent.flaggedTerms.map(String) } : {}),
            ...(finalEvent && typeof finalEvent.modelTarget === 'string' ? { modelTarget: finalEvent.modelTarget } : {}),
          };
        }
        if (streamFailure) {
          accumulated = '';
          options?.onStreamReset?.();
          if (isRefusalError(streamFailure)) {
            throw streamFailure;
          }
          serverError = streamFailure;
        }
      } else {
        const data = await response.json();
        const text = data.promptText || data.content || '';
        if (text) {
          const cleanText = sanitizePromptOutput(text);
          const quality = parseQualityReport(data.quality);
          const assumptions = parseAssumptionsList(data.assumptions);
          const depth =
            typeof data.depth === 'string' && (DEPTHS as readonly string[]).includes(data.depth)
              ? (data.depth as Depth)
              : undefined;
          const profileMeta = data.useCaseProfile && typeof data.useCaseProfile === 'object' ? data.useCaseProfile : undefined;
          return {
            promptText: cleanText,
            ...(typeof data.generationId === 'string' ? { generationId: data.generationId } : {}),
            ...(typeof data.promptVersion === 'string' ? { promptVersion: data.promptVersion } : {}),
            ...(depth ? { depth } : {}),
            ...(quality ? { quality } : {}),
            ...(assumptions !== undefined ? { assumptions } : {}),
            ...(data.truncated === true ? { truncated: true } : {}),
            ...(typeof data.message === 'string' ? { message: data.message } : {}),
            ...(Array.isArray(profileMeta?.missingSections) ? { missingSections: profileMeta.missingSections.map(String) } : {}),
            ...(Array.isArray(profileMeta?.flaggedTerms) ? { flaggedTerms: profileMeta.flaggedTerms.map(String) } : {}),
            ...(typeof data.modelTarget === 'string' ? { modelTarget: data.modelTarget } : {}),
          };
        }
      }
    } else if (response.status === 429) {
      throw await quotaApiError(response);
    } else {
      serverError = await readStructuredServerError(response);
      if (response.status === 422 || isRefusalError(serverError)) {
        throw serverError;
      }
    }
  } catch (err: any) {
    if (
      err?.name === 'AbortError' ||
      err?.code === 'FREE_TIER_QUOTA_EXCEEDED' ||
      err?.statusCode === 429 ||
      isRefusalError(err)
    ) {
      throw err;
    }
    console.warn('[Bedrock] Server synthesis not available, falling back:', err);
    if (!serverError) {
      serverError = err instanceof ApiError ? err : new ApiError(err?.message || "Bedrock couldn't complete that request right now. Please try again in a moment.", false, 'Bedrock Cloud', 503);
    }
  }

  // 2. Client fallback if client keys configured (Strictly Desktop App only)
  if (isDesktopApp()) {
    const localGate = checkIdeaInput(idea.ideaText);
    if (!localGate.ok) {
      throw needsDetailApiError(IDEA_GATE_MESSAGE, localGate.reason);
    }
    if (hasClientKey) {
      const userContext = [
        idea.ideaText,
        understoodText,
        ...answers.map((a) => textOf(a)),
        ...questions.map((q) => q.questionText),
      ]
        .filter(Boolean)
        .join('\n');
      const streamGuard = createMarkerStreamGuard(
        onToken,
        ['BEDROCK_NOT_ALLOWED', 'BEDROCK_NEEDS_SUPPORT'],
        userContext
      );
      const raw = await callClientAi(userPrompt, systemPrompt, {
        temperature: profile.temperature,
        onToken: onToken ? (token) => streamGuard.push(token) : undefined,
        purpose: 'synthesize',
        targetType: idea.targetType,
        userIdea: idea.ideaText,
        validateAndRetry: false,
      });
      const markerAfterStream = await streamGuard.finish();
      const matchedMarker =
        markerAfterStream ||
        matchRefusalMarker(raw, ['BEDROCK_NOT_ALLOWED', 'BEDROCK_NEEDS_SUPPORT'], userContext);
      if (matchedMarker) {
        options?.onStreamReset?.();
        throw buildMarkerApiError(matchedMarker);
      }

      const initialDoc = sanitizePromptOutput(raw);
      const localFaults = checkDocument(initialDoc, {
        idea: idea.ideaText,
        understanding: understoodText,
        questions,
        answers,
        targetType: idea.targetType,
      });

      // D6: on desktop BYOK, ask the user before spending one more paid AI call to improve a section.
      let finalDoc = initialDoc;
      let status: QualityStatus = localFaults.length === 0 ? 'passed' : 'needs_attention';
      let remainingFaults = localFaults;

      if (localFaults.length > 0 && options?.confirmRepair) {
        const wantsRepair = await options.confirmRepair({
          section: localFaults[0].section,
          issueCount: localFaults.length,
        });
        if (wantsRepair) {
          options.onPhase?.('checking');
          const improved = await improveDocument({
            document: initialDoc,
            truncated: false,
            idea: idea.ideaText,
            request: userPrompt,
            targetType: idea.targetType,
            deadlineAt: Date.now() + 45_000,
            findFaults: (doc) =>
              checkDocument(doc, {
                idea: idea.ideaText,
                understanding: understoodText,
                questions,
                answers,
                targetType: idea.targetType,
              }),
            callAi: async (repairUser, repairSystem) => {
              const text = await callClientAi(repairUser, repairSystem, {
                temperature: Math.min(0.2, profile.temperature),
                purpose: 'synthesize',
                targetType: idea.targetType,
                userIdea: idea.ideaText,
                validateAndRetry: false,
              });
              return { text, model: 'desktop-byok' };
            },
          });
          finalDoc = improved.document;
          remainingFaults = improved.faults;
          status = qualityStatus(improved);
        }
      }

      return {
        promptText: finalDoc,
        promptVersion: PROMPT_VERSION,
        depth: chosenDepth,
        quality: {
          status,
          issues: publicIssues(remainingFaults),
        },
        assumptions: readAssumptions(finalDoc),
      };
    }

    if (serverError) throw serverError;
    throw new ApiError(
      'No API key configured. Please set your Google Gemini or Groq key in Settings or connect to Bedrock Cloud.',
      true,
      'Bedrock Workspace',
      401
    );
  }

  if (serverError) throw serverError;
  throw serverUnavailableError();
};

export const synthesizePrompt = async (
  idea: IdeaPayload,
  answers: Answer[],
  questions: Question[],
  onToken?: (token: string) => void
): Promise<string> => {
  const res = await synthesizePromptWithMeta(idea, answers, questions, onToken ? { onToken } : undefined);
  return res.promptText;
};

export const refinePromptWithMeta = async (
  currentPrompt: string,
  followUp: string,
  conversationHistory?: Array<{ role: string; content: string }>,
  options?: RefineOptions
): Promise<RefineResult> => {
  const isDesktop = isDesktopApp();
  const keys = getActiveApiKeys();
  const hasClientKey = Boolean(
    keys.geminiKey || keys.groqKey || keys.openAiKey || keys.openRouterKey || keys.huggingFaceKey
  );
  const requestedSection = options?.section?.trim() || undefined;
  const targetType = options?.targetType || undefined;

  let serverError: ApiError | null = null;

  // 1. Try secure backend refine first (on desktop too, so a 422 refusal never falls through to a client provider)
  try {
    const authHeaders = await getAuthHeaders();
    const response = await fetch('/api/ai/refine', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        currentPrompt,
        instruction: followUp,
        conversationHistory,
        ...(requestedSection ? { section: requestedSection } : {}),
        ...(targetType ? { targetType } : {}),
      }),
    });

    if (response.ok) {
      const data = await response.json();
      if (data.updatedMarkdown) {
        const extracted = extractRefineResult(data.updatedMarkdown, currentPrompt, followUp);
        const cleanDoc = sanitizeRenderedPrompt(extracted.updatedMarkdown);
        const diffSections = Array.isArray(data.changedSections)
          ? data.changedSections.map(String)
          : changedSections(currentPrompt, cleanDoc);
        return {
          updatedMarkdown: cleanDoc,
          summary: data.summary || extracted.summary,
          changedSections: diffSections,
          ...(typeof data.modelTarget === 'string' ? { modelTarget: data.modelTarget } : {}),
        };
      }
    } else if (response.status === 429) {
      throw await quotaApiError(response);
    } else {
      serverError = await readStructuredServerError(response);
      if (response.status === 422 || isRefusalError(serverError)) {
        throw serverError;
      }
    }
  } catch (err: any) {
    if (
      err?.code === 'FREE_TIER_QUOTA_EXCEEDED' ||
      err?.statusCode === 429 ||
      isRefusalError(err)
    ) {
      throw err;
    }
    console.warn('[Bedrock] Server refine not available, falling back:', err);
  }

  if (serverError) throw serverError;

  // 2. Client BYOK refinement fallback when server is unreachable: Strictly Desktop App only
  if (isDesktop && hasClientKey) {
    const localGate = checkIdeaInput(followUp);
    if (!localGate.ok) {
      throw needsDetailApiError(INSTRUCTION_GATE_MESSAGE, localGate.reason);
    }
    const section = requestedSection ? findNamedSection(currentPrompt, requestedSection) : null;
    const baseSystem = buildRefineSystemPrompt(targetType || inferRoleFromDocument(currentPrompt));
    const systemPrompt = section ? `${baseSystem}\n\n${REFINE_SECTION_RULE}` : baseSystem;

    const recentHistoryText = conversationHistory && conversationHistory.length > 0
      ? `\n\nRecent Refinement History:\n` +
        conversationHistory
          .slice(-6)
          .map(m => `${m.role === 'user' ? 'User' : 'Architect'}: ${m.content}`)
          .join('\n')
      : '';

    const userPrompt = `Current Prompt Document:\n${currentPrompt}${section ? `\n\nSECTION TO CHANGE:\n${section.heading}` : ''}${recentHistoryText}\n\nLatest User Feedback / Refinement Request:\n${followUp}`;

    const refineUserContext = `${currentPrompt}\n${followUp}`;
    const runClientRefine = async (temperature: number): Promise<RefineResult | null> => {
      const raw = await callClientAi(userPrompt, systemPrompt, {
        temperature,
        purpose: 'refine',
        userIdea: refineUserContext,
      });
      const marker = matchRefusalMarker(
        raw,
        ['BEDROCK_NOT_ALLOWED', 'BEDROCK_NEEDS_SUPPORT', 'BEDROCK_NO_CHANGE'],
        refineUserContext
      );
      if (marker) {
        throw buildMarkerApiError(marker);
      }
      const extracted = extractRefineResult(raw, section ? '' : currentPrompt, followUp);
      if (!extracted.updatedMarkdown) return null;

      if (section) {
        const whole = findSection(extracted.updatedMarkdown, section.heading);
        const answer = whole ? extracted.updatedMarkdown.slice(whole.start, whole.end) : extracted.updatedMarkdown;
        const written = readSectionAnswer(answer, section.heading);
        const replaced = written && written !== 'ok' ? replaceSection(currentPrompt, section.heading, written) : null;
        if (!replaced) {
          throw new ApiError('The section could not be changed this time. Your document is unchanged. Please try again.', false, 'Bedrock Workspace', 503);
        }
        const cleanDoc = sanitizeRenderedPrompt(replaced);
        return {
          updatedMarkdown: cleanDoc,
          summary: extracted.summary,
          changedSections: changedSections(currentPrompt, cleanDoc),
        };
      }

      const cleanDoc = sanitizeRenderedPrompt(extracted.updatedMarkdown);
      return {
        updatedMarkdown: cleanDoc,
        summary: extracted.summary,
        changedSections: changedSections(currentPrompt, cleanDoc),
      };
    };

    try {
      const first = await runClientRefine(0.4);
      if (first) return first;
    } catch (err: any) {
      if (err?.isApiKeyError || isRefusalError(err)) throw err;
      console.warn('[Bedrock] Direct refinement error, attempting retry...', err);
      try {
        const retry = await runClientRefine(0.3);
        if (retry) return retry;
      } catch (retryErr: any) {
        if (retryErr?.isApiKeyError || isRefusalError(retryErr)) throw retryErr;
        console.warn('[Bedrock] Client AI refinement failed:', retryErr);
      }
    }
  }

  if (isDesktop) {
    throw new ApiError(
      'No API key configured. Please set your Google Gemini or Groq key to refine prompt.',
      true,
      'Bedrock Workspace',
      401
    );
  }

  throw serverUnavailableError();
};

export const refinePrompt = async (
  currentPrompt: string,
  followUp: string,
  conversationHistory?: Array<{ role: string; content: string }>
): Promise<{ updatedMarkdown: string; summary: string }> => {
  const res = await refinePromptWithMeta(currentPrompt, followUp, conversationHistory);
  return { updatedMarkdown: res.updatedMarkdown, summary: res.summary };
};

export const rateGeneration = async (
  generationId: string,
  rating: 'up' | 'down',
  reasons: RatingReason[] = []
): Promise<RatingResponse> => {
  const authHeaders = await getAuthHeaders();
  const response = await fetch('/api/prompts?action=rate', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      generationId,
      rating,
      reasons: rating === 'down' ? reasons.slice(0, 3) : [],
    }),
  });
  if (response.ok) {
    return { ok: true };
  }
  if (response.status === 404 || response.status === 503) {
    return { unavailable: true };
  }
  throw await readStructuredServerError(response);
};

export interface ArenaBenchmarkMetrics {
  latencyMs: number;
  ttftMs: number;
  tokenCount: number;
  tokensPerSec: number;
}

/**
 * Tests prompts against frontier and open-source models using callLLM with per-model tuning merged inside.
 */
export const testPrompt = async (
  modelId: string,
  systemPrompt: string,
  userPrompt: string,
  onToken?: (token: string) => void
): Promise<string> => {
  return await callLLM(userPrompt, modelId, 'test', {
    systemPrompt,
    onToken,
  });
};

/**
 * Tests prompts and captures high-resolution Arena metrics (TTFT, total latency, token throughput).
 */
export const testPromptWithMetrics = async (
  modelId: string,
  systemPrompt: string,
  userPrompt: string,
  onToken?: (token: string) => void,
  compareSide?: 'A' | 'B'
): Promise<{ text: string; metrics: ArenaBenchmarkMetrics }> => {
  const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
  let firstTokenTime: number | null = null;

  const text = await callLLM(userPrompt, modelId, 'test', {
    systemPrompt,
    compareSide,
    onToken: (token: string) => {
      if (firstTokenTime === null) {
        firstTokenTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
      }
      if (onToken) onToken(token);
    },
  });

  const endTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const latencyMs = Math.max(1, Math.round(endTime - startTime));
  const ttftMs = firstTokenTime ? Math.max(1, Math.round(firstTokenTime - startTime)) : latencyMs;

  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const tokenCount = Math.max(1, Math.round(words * 1.35));
  const latencySec = Math.max(0.05, latencyMs / 1000);
  const tokensPerSec = Math.round((tokenCount / latencySec) * 10) / 10;

  return {
    text,
    metrics: {
      latencyMs,
      ttftMs,
      tokenCount,
      tokensPerSec,
    },
  };
};

// Workflows API with localStorage fallback for offline / desktop support
const WORKFLOWS_STORAGE_KEY = 'bedrock_saved_workflows';

export const loadWorkflows = async () => {
  if (!isLocalVaultOnly()) {
    try {
      const authHeaders = await getAuthHeaders();
      const response = await fetch('/api/workflows', { headers: authHeaders });
      if (response.ok) {
        return await response.json();
      }
    } catch {
      // Offline / desktop fallback
    }
  }

  try {
    const raw = localStorage.getItem(WORKFLOWS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
};

export const saveWorkflow = async (workflow: { id?: string; title: string; nodes: any[]; edges: any[] }) => {
  if (!isLocalVaultOnly()) {
    try {
      const authHeaders = await getAuthHeaders();
      const response = await fetch('/api/workflows', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(workflow),
      });
      if (response.ok) {
        return await response.json();
      }
      const limitMessage = await describeSaveLimit(response);
      if (limitMessage) reportSyncProblem(limitMessage);
    } catch {
      // Offline / desktop fallback
    }
  }

  try {
    const existing = await loadWorkflows();
    const id = workflow.id || `wf_${Date.now()}`;
    const newWf = { ...workflow, id, updatedAt: new Date().toISOString() };
    const filtered = Array.isArray(existing) ? existing.filter((w: any) => w.id !== id) : [];
    filtered.unshift(newWf);
    localStorage.setItem(WORKFLOWS_STORAGE_KEY, JSON.stringify(filtered));
    return newWf;
  } catch {
    return workflow;
  }
};

export const deleteWorkflow = async (id: string) => {
  if (!isLocalVaultOnly()) {
    try {
      const authHeaders = await getAuthHeaders();
      const response = await fetch(`/api/workflows?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      if (response.ok) {
        return await response.json();
      }
    } catch {
      // Offline / desktop fallback
    }
  }

  try {
    const existing = await loadWorkflows();
    const filtered = Array.isArray(existing) ? existing.filter((w: any) => w.id !== id) : [];
    localStorage.setItem(WORKFLOWS_STORAGE_KEY, JSON.stringify(filtered));
    return { success: true };
  } catch {
    return { success: true };
  }
};
