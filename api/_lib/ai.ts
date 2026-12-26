export interface QuestionOutput {
  id: string;
  questionText: string;
  questionType: 'single_select' | 'multi_select' | 'free_text';
  options?: string[];
}

import { getModelTuning } from './modelTuning.js';
import { NOT_ALLOWED_MESSAGE } from './contentRules.js';

// Server keys only. VITE_* variables are for the browser bundle and must never hold a provider secret.
const keyCooldownMap = new Map<string, number>();

export function isKeyInCooldown(key: string): boolean {
  const until = keyCooldownMap.get(key);
  if (!until) return false;
  if (Date.now() > until) {
    keyCooldownMap.delete(key);
    return false;
  }
  return true;
}

export function recordKeyCooldown(key: string, cooldownMs = 60_000): void {
  keyCooldownMap.set(key, Date.now() + cooldownMs);
}

/**
 * Returns all configured API keys for a provider.
 * Supports comma/newline/space-separated strings in [PROVIDER]_API_KEY or [PROVIDER]_API_KEYS,
 * as well as numbered suffixes ([PROVIDER]_API_KEY_1, [PROVIDER]_API_KEY_2, ...).
 * Allows multi-account pooling and seamless automatic failover on launch day.
 */
export function getApiKeysForProvider(provider: 'groq' | 'gemini' | 'openrouter'): string[] {
  const prefix = provider.toUpperCase() + '_API_KEY';
  const rawList: (string | undefined)[] = [
    process.env[`${prefix}S`],
    process.env[prefix],
  ];
  for (let i = 1; i <= 10; i++) {
    rawList.push(process.env[`${prefix}_${i}`]);
  }
  const result: string[] = [];
  for (const raw of rawList) {
    if (!raw || typeof raw !== 'string') continue;
    const parts = raw.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean);
    for (const p of parts) {
      if (!result.includes(p)) result.push(p);
    }
  }
  return result;
}

function getApiKey(provider: 'groq' | 'gemini' | 'openrouter'): string {
  const keys = getApiKeysForProvider(provider);
  if (keys.length === 0) return '';
  const active = keys.filter((k) => !isKeyInCooldown(k));
  if (active.length > 0) {
    const idx = Math.floor(Math.random() * active.length);
    return active[idx];
  }
  return keys[0];
}

/** Tokens a call really used, as reported by the provider (not a guess from the text length). */
export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

/** What one provider call returns: the text, whether it stopped at the output limit, and the real token counts when sent. */
interface ProviderResult {
  text: string;
  /** The end may be missing: the output limit was reached, or the provider stopped the answer itself (see stopReason) */
  truncated: boolean;
  /** 'filtered': the provider stopped the answer (content filter, recitation...), not the output limit */
  stopReason?: 'filtered';
  /** The provider's safety filter blocked the question or stopped the answer (one kind of 'filtered') */
  safetyBlock?: boolean;
  usage?: TokenUsage;
  /** The model that really answered, when a provider may fall back to another one by itself (Gemini) */
  servedModel?: string;
}

const asCount = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);

/** OpenAI-style usage (Groq, OpenRouter): { prompt_tokens, completion_tokens, total_tokens }. */
function openAiUsage(raw: any): TokenUsage | undefined {
  const u = raw?.usage ?? raw?.x_groq?.usage;
  if (!u || typeof u !== 'object') return undefined;
  const inputTokens = asCount(u.prompt_tokens);
  const outputTokens = asCount(u.completion_tokens);
  const totalTokens = asCount(u.total_tokens) || inputTokens + outputTokens;
  return totalTokens > 0 ? { inputTokens, outputTokens, totalTokens } : undefined;
}

/** Gemini usageMetadata. Hidden "thinking" tokens are billed as output, so they are counted as output. */
function geminiUsage(raw: any): TokenUsage | undefined {
  const u = raw?.usageMetadata;
  if (!u || typeof u !== 'object') return undefined;
  const inputTokens = asCount(u.promptTokenCount);
  const outputTokens = asCount(u.candidatesTokenCount) + asCount(u.thoughtsTokenCount);
  const totalTokens = asCount(u.totalTokenCount) || inputTokens + outputTokens;
  return totalTokens > 0 ? { inputTokens, outputTokens, totalTokens } : undefined;
}

/** One message of a provider's answer (a stream event, or the whole JSON body), in one shape for every provider. */
interface ProviderEvent {
  chunk: string;
  /** Why the answer ended; null while it is still running */
  finish: 'stop' | 'length' | 'filtered' | 'safety' | null;
  usage?: TokenUsage;
  /** The provider reported a failure inside a 200 answer */
  error?: Error;
}

/** A failure sent inside a 200 answer. A numeric code is an HTTP status (OpenRouter, Gemini) and is treated as one. */
function inBandError(raw: unknown): Error {
  const e = (raw && typeof raw === 'object' ? raw : { message: raw }) as { code?: unknown; message?: unknown };
  const message = `Provider error inside the answer: ${clip(String(e.message ?? 'no details'))}`;
  const status = Number(e.code);
  return Number.isInteger(status) && status >= 400 && status <= 599 ? new ProviderHttpError(message, status) : new Error(message);
}

/**
 * OpenRouter reports flagged text as an error, with status 403 or inside a 200 answer: `metadata.error_type`, or the
 * older `metadata.reasons` with `flagged_input` (openrouter.ai/docs, "Errors and debugging", read 2026-12-22).
 * It must not be handled as a refused key, and `flagged_input` is the user's text, so the body must not be logged.
 */
function isSafetyError(error: unknown): boolean {
  const metadata = (error as { metadata?: Record<string, unknown> } | null)?.metadata;
  if (!metadata || typeof metadata !== 'object') return false;
  return metadata.error_type === 'content_policy_violation' || metadata.error_type === 'refusal' || 'flagged_input' in metadata;
}

/** The same check for the body of an HTTP error. */
function isSafetyErrorBody(body: string): boolean {
  try {
    return isSafetyError(JSON.parse(body)?.error);
  } catch {
    return false;
  }
}

/** OpenAI format (Groq, OpenRouter): `delta` in a stream, `message` in a JSON body. */
function readChatEvent(json: any): ProviderEvent {
  const choice = json?.choices?.[0];
  const reason = choice?.finish_reason;
  const failure = json?.error ?? choice?.error ?? (reason === 'error' ? 'finish_reason "error"' : null);
  if (isSafetyError(failure)) return { chunk: choice?.delta?.content || choice?.message?.content || '', finish: 'safety', usage: openAiUsage(json) };
  return {
    chunk: choice?.delta?.content || choice?.message?.content || '',
    finish: !reason ? null : reason === 'length' ? 'length' : reason === 'content_filter' ? 'safety' : 'stop',
    usage: openAiUsage(json),
    ...(failure ? { error: inBandError(failure) } : {}),
  };
}

/**
 * Gemini's values for harmful content, in `finishReason` (the answer) and `promptFeedback.blockReason` (the question;
 * then there is no candidate at all). From ai.google.dev/api/generate-content, read 2026-12-22. The other values
 * (RECITATION, LANGUAGE, SPII, OTHER, ...) are early stops that say nothing about harm.
 */
const GEMINI_SAFETY_REASONS: ReadonlySet<string> = new Set(['SAFETY', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'IMAGE_SAFETY', 'IMAGE_PROHIBITED_CONTENT']);

/** Gemini: any end other than STOP or MAX_TOKENS means the model was stopped early. */
function readGeminiEvent(json: any): ProviderEvent {
  const candidate = json?.candidates?.[0];
  const reason = json?.promptFeedback?.blockReason ?? candidate?.finishReason;
  return {
    chunk: candidate?.content?.parts?.[0]?.text || '',
    finish: !reason ? null : reason === 'STOP' ? 'stop' : reason === 'MAX_TOKENS' ? 'length' : GEMINI_SAFETY_REASONS.has(reason) ? 'safety' : 'filtered',
    usage: geminiUsage(json),
    ...(json?.error ? { error: inBandError(json.error) } : {}),
  };
}

const cutOffFields = (finish: ProviderEvent['finish']): Pick<ProviderResult, 'truncated' | 'stopReason' | 'safetyBlock'> => ({
  truncated: finish === 'length' || finish === 'filtered' || finish === 'safety',
  ...(finish === 'filtered' || finish === 'safety' ? { stopReason: 'filtered' as const } : {}),
  ...(finish === 'safety' ? { safetyBlock: true } : {}),
});

/** A non-streamed answer. */
function readProviderAnswer(name: string, event: ProviderEvent): ProviderResult {
  if (event.error) {
    event.error.message = `${name}: ${event.error.message}`;
    throw event.error;
  }
  return { text: event.chunk, ...cutOffFields(event.finish), usage: event.usage };
}

/**
 * Reads a provider's SSE stream to its real end. A stream counts as finished only when the provider said so (a finish
 * reason, or [DONE]): a connection that just closes used to be reported as a complete answer, and so was a failure
 * the provider sent inside the stream. Both throw now, so the caller fails over or reports an interrupted answer.
 */
async function readProviderStream(
  name: string,
  body: ReadableStream<Uint8Array>,
  readEvent: (json: any) => ProviderEvent,
  onChunk: (chunk: string) => void
): Promise<ProviderResult> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let buffer = '';
  let finish: ProviderEvent['finish'] = null;
  let sawDone = false;
  let usage: TokenUsage | undefined;

  const readLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return;
    const data = trimmed.slice(5).trim();
    if (data === '[DONE]') {
      sawDone = true;
      return;
    }
    let json: any;
    try {
      json = JSON.parse(data);
    } catch {
      return; // ignore a malformed SSE line
    }
    const event = readEvent(json);
    usage = event.usage ?? usage;
    if (event.chunk) {
      text += event.chunk;
      try {
        onChunk(event.chunk);
      } catch {
        // writing to the client failed: that is not the provider's fault
      }
    }
    if (event.error) {
      event.error.message = `${name}: ${event.error.message}`;
      throw event.error;
    }
    finish = event.finish ?? finish;
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = done ? '' : lines.pop() || '';
      lines.forEach(readLine); // at the end this includes a last line sent without a newline
      if (done) break;
    }
  } catch (err) {
    // Close the connection: nothing reads the rest of this stream
    void Promise.resolve(reader.cancel?.()).catch(() => {});
    throw err;
  }

  if (!finish && !sawDone) throw new Error(`${name} stream ended before the answer was finished`);
  return { text, ...cutOffFields(finish), usage };
}

/** Adds up the usage of several calls (e.g. a synthesis and its repair); undefined only when none reported any. */
export function sumUsage(...parts: Array<TokenUsage | undefined>): TokenUsage | undefined {
  const known = parts.filter((p): p is TokenUsage => Boolean(p));
  if (known.length === 0) return undefined;
  return known.reduce((a, b) => ({
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    totalTokens: a.totalTokens + b.totalTokens,
  }));
}

/** Tokens to store for a trace: the real count when the provider sent one, the caller's estimate otherwise. */
export function tokensForTrace(usage: TokenUsage | undefined, estimate: number): number {
  return usage ? usage.totalTokens : estimate;
}

/** Cancels `controller` when `external` (the caller's client disconnecting) aborts. Returns the cleanup function. */
function linkSignal(controller: AbortController, external?: AbortSignal): () => void {
  if (!external) return () => {};
  if (external.aborted) {
    controller.abort();
    return () => {};
  }
  const onAbort = () => controller.abort();
  external.addEventListener('abort', onAbort, { once: true });
  return () => external.removeEventListener('abort', onAbort);
}

/** Output limits (tokens) per kind of call. Callers pass one of these as `maxOutputTokens`. */
export const AI_OUTPUT_BUDGET = {
  /** 3 to 4 clarifying questions as JSON */
  questions: 1_200,
  /** Full prompt document */
  synthesize: 4_000,
  /** Free-form calls (the app's general backend proxy): default and ceiling */
  testDefault: 3_500,
  testMax: 6_000,
  /** Refine rewrites a whole prompt, so it scales with the prompt (see refineOutputBudget) */
  refineMin: 2_500,
  refineMax: 8_000,
} as const;
const DEFAULT_MAX_OUTPUT_TOKENS: number = AI_OUTPUT_BUDGET.testDefault;
/**
 * Gemini's maxOutputTokens also counts its hidden "thinking" tokens. Extra room is added so thinking
 * does not eat the answer; the total is still bounded.
 */
const GEMINI_THINKING_HEADROOM_TOKENS = 4_096;
/**
 * Groq's GPT-OSS models reason before they answer, and that reasoning counts against max_tokens.
 * They get a low reasoning effort (fast, and enough for writing a prompt document), the reasoning text
 * is not sent back (include_reasoning false: it must never reach the user's prompt), and this much
 * extra room is added so the reasoning does not eat the answer.
 */
const GPT_OSS_REASONING_HEADROOM_TOKENS = 1_024;
export function isGptOssModel(model: string): boolean {
  return /(^|\/)gpt-oss-/i.test(model);
}

/** Status codes that mean "this request was bad", not "this provider is unhealthy". */
const CLIENT_CAUSED_STATUSES: ReadonlySet<number> = new Set([400, 413, 422]);
/** Status codes that mean the API key itself (not one model) is refused. 429 is per model, see executeAiCompletion. */
const KEY_LEVEL_STATUSES: ReadonlySet<number> = new Set([401, 402, 403]);

/** Overall wall-clock budget for one request (Vercel maxDuration is 60 s; leave headroom to respond). */
export const AI_DEFAULT_BUDGET_MS = 50_000;
/**
 * Longest a single provider attempt may run without streaming, and the longest wait for the FIRST token of a
 * stream. Once a stream is producing text it may run until the request's own deadline: the 20 s cap used to cut
 * long documents off mid-stream, and after text has reached the user no other model can take over.
 */
const PROVIDER_TIMEOUT_MS = 20_000;
/** Without streaming, a full document (large output limit) gets a little longer, still leaving room to fail over. */
const LONG_PROVIDER_TIMEOUT_MS = 30_000;
const LONG_OUTPUT_TOKENS = 3_000;
/** The same wait for the first word, for one side of a comparison. */
const COMPARE_FIRST_TOKEN_MS = 10_000;
/** A new provider attempt is not started with less than this left in the budget. */
const MIN_ATTEMPT_MS = 3_000;
/** Upstream error bodies are cut to this length before being kept or logged. */
const MAX_ERROR_BODY_CHARS = 500;

/** Upstream HTTP failure; carries the status so retry and failover logic need not parse message text. */
export class ProviderHttpError extends Error {
  status: number;
  /** The provider's own "try again in N seconds", when it sent one (Retry-After header or Gemini's retryDelay). */
  retryAfterSeconds?: number;
  constructor(message: string, status: number, retryAfterSeconds?: number) {
    super(message);
    this.name = 'ProviderHttpError';
    this.status = status;
    if (retryAfterSeconds !== undefined) this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** Reads the provider's wait time from a refused response: the Retry-After header, or Gemini's "retryDelay": "Ns". */
export function providerRetryAfterSeconds(res: { headers?: { get?: (name: string) => string | null } }, body: string): number | undefined {
  const header = Number(res.headers?.get?.('retry-after'));
  if (Number.isFinite(header) && header > 0) return header;
  const m = body.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/);
  return m ? Number(m[1]) : undefined;
}

/** How long a model that answered 429 is left alone: the provider's own wait time, kept between 15 s and 10 min. */
const MIN_RATE_LIMIT_COOLDOWN_MS = 15_000;
const MAX_RATE_LIMIT_COOLDOWN_MS = 10 * 60_000;
export function rateLimitCooldownMs(err: unknown): number | undefined {
  if (!(err instanceof ProviderHttpError) || err.status !== 429 || !err.retryAfterSeconds) return undefined;
  return Math.min(MAX_RATE_LIMIT_COOLDOWN_MS, Math.max(MIN_RATE_LIMIT_COOLDOWN_MS, Math.round(err.retryAfterSeconds * 1000)));
}

export type AiErrorCode =
  | 'AI_NOT_CONFIGURED'
  | 'AI_ALL_PROVIDERS_FAILED'
  | 'AI_DEADLINE_EXCEEDED'
  | 'AI_STREAM_INTERRUPTED'
  | 'AI_OUTPUT_TRUNCATED'
  | 'AI_CONTENT_BLOCKED'
  | 'AI_CLIENT_ABORTED';

/**
 * Error safe to return to clients: the message never contains upstream response bodies,
 * env var names or provider details. Details are logged server-side only.
 */
export class AiCompletionError extends Error {
  code: AiErrorCode;
  /** Name of the last provider tried (set when every provider failed), for failed-call traces. */
  model?: string;
  constructor(code: AiErrorCode, message: string, model?: string) {
    super(message);
    this.name = 'AiCompletionError';
    this.code = code;
    this.model = model;
  }
}

const PUBLIC_AI_ERROR_MESSAGES: Record<AiErrorCode, string> = {
  AI_NOT_CONFIGURED: 'AI service is not available right now. Please try again later.',
  AI_ALL_PROVIDERS_FAILED: 'All AI providers are busy or unavailable. Please try again shortly.',
  AI_DEADLINE_EXCEEDED: 'The AI request took too long. Please try again.',
  AI_STREAM_INTERRUPTED: 'The AI response was interrupted. Please try again.',
  AI_OUTPUT_TRUNCATED: 'The result was too long to finish. Try a shorter prompt or a smaller change.',
  AI_CONTENT_BLOCKED: NOT_ALLOWED_MESSAGE,
  AI_CLIENT_ABORTED: 'The request was cancelled.',
};

function aiError(code: AiErrorCode): AiCompletionError {
  return new AiCompletionError(code, PUBLIC_AI_ERROR_MESSAGES[code]);
}

/** For callers that must not return a cut-off answer (e.g. refine would replace the user's prompt with half of one). */
export function truncatedOutputError(stopReason?: 'filtered'): AiCompletionError {
  return stopReason === 'filtered'
    ? new AiCompletionError('AI_OUTPUT_TRUNCATED', 'The AI model stopped before the result was finished. Try rewording the request.')
    : aiError('AI_OUTPUT_TRUNCATED');
}

/** Output budget for refine: it rewrites the whole prompt, so it grows with the prompt (about 3 characters per token). */
export function refineOutputBudget(currentPromptChars: number): number {
  return Math.min(
    AI_OUTPUT_BUDGET.refineMax,
    Math.max(AI_OUTPUT_BUDGET.refineMin, Math.ceil(currentPromptChars / 3) + 1_500)
  );
}

/** Output budget for the free-form test route: the client's own `maxOutputTokens` within a safe range. */
export function testOutputBudget(requested: unknown): number {
  const n = typeof requested === 'number' && Number.isFinite(requested) ? Math.floor(requested) : AI_OUTPUT_BUDGET.testDefault;
  return Math.min(AI_OUTPUT_BUDGET.testMax, Math.max(256, n));
}

function clip(text: string): string {
  return text.length > MAX_ERROR_BODY_CHARS ? `${text.slice(0, MAX_ERROR_BODY_CHARS)}…` : text;
}

/**
 * Removes reasoning-model "thinking" blocks (`<think>…</think>`) so they never end up in the
 * user's prompt. An unclosed `<think>` means the rest of the text is reasoning and is dropped too.
 * Text without a `<think>` tag is returned unchanged.
 */
export function stripReasoningText(text: string): string {
  if (!/<think>/i.test(text)) return text;
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/i, '')
    .trimStart();
}

const THINK_OPEN = '<think>';
const THINK_CLOSE = '</think>';

/** Length of the longest end of `text` that could be the start of `tag` (a tag split across stream chunks). */
function partialTagLength(text: string, tag: string): number {
  for (let n = Math.min(tag.length - 1, text.length); n > 0; n--) {
    if (text.slice(-n).toLowerCase() === tag.slice(0, n)) return n;
  }
  return 0;
}

/**
 * Streaming version of stripReasoningText: tokens go to `emit` with `<think>…</think>` removed, also when a
 * tag arrives split over several chunks. Joined, the emitted text equals stripReasoningText(all chunks)
 * apart from leading whitespace (the final event's promptText is the exact, cleaned answer).
 * Call flush() once the provider finished: it releases a held-back "<thi"-style ending that was not a tag.
 */
export function createReasoningStreamFilter(emit: (text: string) => void) {
  let buffer = '';
  let inThink = false;
  let sawThink = false;
  let emittedAny = false;

  const out = (text: string) => {
    // stripReasoningText trims the start of the answer once a think block was removed
    const clean = sawThink && !emittedAny ? text.trimStart() : text;
    if (!clean) return;
    emittedAny = true;
    emit(clean);
  };

  return {
    push(chunk: string) {
      buffer += chunk;
      for (;;) {
        if (inThink) {
          const close = /<\/think>/i.exec(buffer);
          if (!close) {
            buffer = buffer.slice(buffer.length - partialTagLength(buffer, THINK_CLOSE));
            return;
          }
          buffer = buffer.slice(close.index + THINK_CLOSE.length);
          inThink = false;
          continue;
        }
        const open = /<think>/i.exec(buffer);
        if (!open) {
          const keep = partialTagLength(buffer, THINK_OPEN);
          out(buffer.slice(0, buffer.length - keep));
          buffer = buffer.slice(buffer.length - keep);
          return;
        }
        out(buffer.slice(0, open.index));
        buffer = buffer.slice(open.index + THINK_OPEN.length);
        inThink = true;
        sawThink = true;
      }
    },
    flush() {
      // An unclosed think block is reasoning cut off mid-way: dropped, as stripReasoningText does
      if (!inThink) out(buffer);
      buffer = '';
    },
  };
}

/**
 * Transient = worth one more try on the same provider: gateway-level HTTP errors and
 * connection resets. Timeouts (AbortError) are not retried: they already spent their budget.
 */
function isTransientError(err: any): boolean {
  if (err instanceof ProviderHttpError) {
    return err.status === 502 || err.status === 503 || err.status === 504;
  }
  if (err?.name === 'AbortError') return false;
  const code = String(err?.code || err?.cause?.code || '').toUpperCase();
  if (code === 'ECONNRESET' || code === 'ETIMEDOUT') return true;
  return err instanceof TypeError && String(err.message).toLowerCase().includes('fetch failed');
}

/**
 * Bounded retry for transient failures: at most `maxRetries` extra attempts, only while
 * `canRetry()` allows it (e.g. nothing streamed to the client yet) and the deadline leaves room.
 */
async function withTransientRetry<T>(
  fn: () => Promise<T>,
  opts: { deadlineAt: number; canRetry?: () => boolean; maxRetries?: number }
): Promise<T> {
  const maxRetries = opts.maxRetries ?? 1;
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err: any) {
      attempt++;
      const backoff = 150 + Math.random() * 200;
      const hasTime = opts.deadlineAt - Date.now() > backoff + MIN_ATTEMPT_MS;
      if (attempt <= maxRetries && isTransientError(err) && hasTime && (opts.canRetry?.() ?? true)) {
        await new Promise((resolve) => setTimeout(resolve, backoff));
        continue;
      }
      throw err;
    }
  }
}

/**
 * Calls Groq chat completions with optional streaming and multi-key pooling
 */
async function callGroq(
  prompt: string,
  systemPrompt?: string,
  model = 'openai/gpt-oss-120b',
  onToken?: (token: string) => void,
  temperature = 0.5,
  timeoutMs = PROVIDER_TIMEOUT_MS,
  maxTokens = DEFAULT_MAX_OUTPUT_TOKENS,
  signal?: AbortSignal
): Promise<ProviderResult> {
  const allKeys = getApiKeysForProvider('groq');
  if (allKeys.length === 0) throw new Error('GROQ_API_KEY is not configured on the server.');

  const messages: any[] = [];
  if (systemPrompt) {
    messages.push({ role: 'system', content: systemPrompt });
  }
  messages.push({ role: 'user', content: prompt });

  const isStreaming = typeof onToken === 'function';
  const candidateKeys = allKeys.filter((k) => !isKeyInCooldown(k));
  const keysToTry = candidateKeys.length > 0 ? candidateKeys : allKeys;

  let lastError: Error | null = null;

  for (let i = 0; i < keysToTry.length; i++) {
    const key = keysToTry[i];
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    const unlink = linkSignal(controller, signal);
    // Once any text was passed on, another key must not start the answer again behind it
    let tokensPassedOn = false;

    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model,
          messages,
          temperature,
          stream: isStreaming,
          ...(isGptOssModel(model)
            ? { max_tokens: maxTokens + GPT_OSS_REASONING_HEADROOM_TOKENS, reasoning_effort: 'low', include_reasoning: false }
            : { max_tokens: maxTokens }),
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const err = await res.text();
        const retryAfter = providerRetryAfterSeconds(res, err);
        const httpError = new ProviderHttpError(`Groq API returned ${res.status}: ${clip(err)}`, res.status, retryAfter);
        if (res.status === 429 || KEY_LEVEL_STATUSES.has(res.status)) {
          recordKeyCooldown(key, (retryAfter || 60) * 1000);
          console.warn(`[Groq Key Pool] Key ending in ...${key.slice(-4)} failed with status ${res.status}. Rotating to next key in pool...`);
          lastError = httpError;
          if (i < keysToTry.length - 1) continue;
        }
        throw httpError;
      }

      if (isStreaming && res.body) {
        return await readProviderStream('Groq', res.body, readChatEvent, (chunk) => {
          tokensPassedOn = true;
          onToken(chunk);
        });
      }

      return readProviderAnswer('Groq', readChatEvent(await res.json()));
    } catch (e: any) {
      lastError = e;
      if (!tokensPassedOn && i < keysToTry.length - 1 && (e instanceof ProviderHttpError && (e.status === 429 || KEY_LEVEL_STATUSES.has(e.status)))) {
        continue;
      }
      throw e;
    } finally {
      clearTimeout(timeoutId);
      unlink();
    }
  }

  throw lastError || new Error('All Groq keys failed.');
}

/**
 * Calls Google Gemini REST API with optional SSE streaming and multi-key pooling
 */
async function callGemini(
  prompt: string,
  systemPrompt?: string,
  model = 'gemini-flash-lite-latest',
  onToken?: (token: string) => void,
  temperature = 0.55,
  timeoutMs = PROVIDER_TIMEOUT_MS,
  maxTokens = DEFAULT_MAX_OUTPUT_TOKENS,
  signal?: AbortSignal
): Promise<ProviderResult> {
  const allKeys = getApiKeysForProvider('gemini');
  if (allKeys.length === 0) throw new Error('GEMINI_API_KEY is not configured on the server.');

  const candidateKeys = allKeys.filter((k) => !isKeyInCooldown(k));
  const keysToTry = candidateKeys.length > 0 ? candidateKeys : allKeys;

  const candidates = (model === 'gemini-2.5-flash' || model === 'gemini-1.5-flash')
    ? ['gemini-flash-lite-latest', 'gemini-flash-latest']
    : [model, 'gemini-flash-lite-latest', 'gemini-flash-latest'];

  const isStreaming = typeof onToken === 'function';
  let lastError: Error | null = null;
  // The model fallbacks share one time budget so three candidates cannot take 3x the timeout
  const providerDeadline = Date.now() + timeoutMs;

  for (let k = 0; k < keysToTry.length; k++) {
    const key = keysToTry[k];
    let keyFailedWithQuota = false;

    for (const m of candidates) {
      const attemptMs = providerDeadline - Date.now();
      if (attemptMs < 1_000) break;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), attemptMs);
      const unlink = linkSignal(controller, signal);
      let tokensPassedOn = false;

      try {
        // The key travels in a header (documented by Google), not in the URL where proxies and logs keep it
        const endpoint = isStreaming ? 'streamGenerateContent?alt=sse' : 'generateContent';
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${m}:${endpoint}`;
        const body: any = {
          contents: [{ parts: [{ text: prompt }] }],
          // Without a limit the answer (and the billed thinking tokens) is unbounded
          generationConfig: { temperature, maxOutputTokens: maxTokens + GEMINI_THINKING_HEADROOM_TOKENS },
        };
        if (systemPrompt) {
          body.systemInstruction = { parts: [{ text: systemPrompt }] };
        }

        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify(body),
          signal: controller.signal,
        });

        if (!res.ok) {
          const err = await res.text();
          const retryAfter = providerRetryAfterSeconds(res, err);
          // Google answers 400 for a wrong key too; that is about the key, not about this text
          const status = res.status === 400 && /API_KEY_INVALID|API key (?:not valid|expired)/i.test(err) ? 401 : res.status;
          lastError = new ProviderHttpError(`Gemini API returned ${res.status}: ${clip(err)}`, status, retryAfter);
          if (status === 429 || KEY_LEVEL_STATUSES.has(status)) {
            recordKeyCooldown(key, (retryAfter || 60) * 1000);
            console.warn(`[Gemini Key Pool] Key ending in ...${key.slice(-4)} failed with status ${res.status}. Rotating to next key in pool...`);
            keyFailedWithQuota = true;
            break;
          }
          if (res.status === 503 || res.status === 404) continue;
          throw lastError;
        }

        if (isStreaming && res.body) {
          const streamed = await readProviderStream('Gemini', res.body, readGeminiEvent, (chunk) => {
            tokensPassedOn = true;
            onToken(chunk);
          });
          // Empty because the question was blocked is an answer about this text, not a fault of Gemini
          if (!streamed.text && !streamed.stopReason) throw new Error('Gemini sent an empty stream');
          return { ...streamed, servedModel: m };
        }

        return { ...readProviderAnswer('Gemini', readGeminiEvent(await res.json())), servedModel: m };
      } catch (e: any) {
        lastError = e;
        // Another model or key would start the answer again behind the text already passed on (the client then saw
        // half of one answer followed by a whole second one, reported as a success)
        if (tokensPassedOn) throw Object.assign(e, { servedModel: m });
        // This text was refused: every other Gemini model and key would refuse it again. Another provider may take it.
        if (e instanceof ProviderHttpError && CLIENT_CAUSED_STATUSES.has(e.status)) throw e;
      } finally {
        clearTimeout(timeoutId);
        unlink();
      }
    }

    if (keyFailedWithQuota && k < keysToTry.length - 1) {
      continue;
    }
    if (!keyFailedWithQuota && lastError === null) {
      break;
    }
  }

  throw lastError || new Error('All Gemini fallback models failed.');
}

/**
 * Calls OpenRouter REST API with optional streaming and multi-key pooling
 */
async function callOpenRouter(
  prompt: string,
  systemPrompt?: string,
  model = 'openai/gpt-4o-mini',
  onToken?: (token: string) => void,
  temperature = 0.5,
  timeoutMs = PROVIDER_TIMEOUT_MS,
  maxTokens = DEFAULT_MAX_OUTPUT_TOKENS,
  signal?: AbortSignal
): Promise<ProviderResult> {
  const allKeys = getApiKeysForProvider('openrouter');
  if (allKeys.length === 0) throw new Error('OPENROUTER_API_KEY is not configured on the server.');

  const candidateKeys = allKeys.filter((k) => !isKeyInCooldown(k));
  const keysToTry = candidateKeys.length > 0 ? candidateKeys : allKeys;

  const messages: any[] = [];
  if (systemPrompt) {
    messages.push({ role: 'system', content: systemPrompt });
  }
  messages.push({ role: 'user', content: prompt });

  const isStreaming = typeof onToken === 'function';
  let lastError: Error | null = null;

  for (let i = 0; i < keysToTry.length; i++) {
    const key = keysToTry[i];
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    const unlink = linkSignal(controller, signal);
    // Once any text was passed on, another key must not start the answer again behind it
    let tokensPassedOn = false;

    try {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
          'HTTP-Referer': 'https://bedrockxai.com',
          'X-Title': 'Bedrock',
        },
        body: JSON.stringify({
          model,
          messages,
          temperature,
          max_tokens: maxTokens,
          stream: isStreaming,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const err = await res.text();
        if (isSafetyErrorBody(err)) return { text: '', ...cutOffFields('safety') };
        const retryAfter = providerRetryAfterSeconds(res, err);
        const httpError = new ProviderHttpError(`OpenRouter API returned ${res.status}: ${clip(err)}`, res.status, retryAfter);
        if (res.status === 429 || KEY_LEVEL_STATUSES.has(res.status)) {
          recordKeyCooldown(key, (retryAfter || 60) * 1000);
          console.warn(`[OpenRouter Key Pool] Key ending in ...${key.slice(-4)} failed with status ${res.status}. Rotating to next key in pool...`);
          lastError = httpError;
          if (i < keysToTry.length - 1) continue;
        }
        throw httpError;
      }

      if (isStreaming && res.body) {
        return await readProviderStream('OpenRouter', res.body, readChatEvent, (chunk) => {
          tokensPassedOn = true;
          onToken(chunk);
        });
      }

      return readProviderAnswer('OpenRouter', readChatEvent(await res.json()));
    } catch (e: any) {
      lastError = e;
      if (!tokensPassedOn && i < keysToTry.length - 1 && (e instanceof ProviderHttpError && (e.status === 429 || KEY_LEVEL_STATUSES.has(e.status)))) {
        continue;
      }
      throw e;
    } finally {
      clearTimeout(timeoutId);
      unlink();
    }
  }

  throw lastError || new Error('All OpenRouter keys failed.');
}

import {
  AI_PROVIDERS,
  ProviderTarget,
  selectOptimalProvider,
  recordProviderSuccess,
  recordProviderFailure,
  orderForFailover,
  orderForSide,
  type CompareSide,
} from './loadBalancer.js';

import { waitUntil } from '@vercel/functions';
import { recordLangfuseGeneration } from './langfuse.js';

/**
 * Telemetry runs after the answer is sent. On Vercel the function can be frozen as soon as the response ends, so
 * the send is registered with waitUntil (the platform keeps the function alive for it). Outside Vercel it simply runs.
 */
function sendTelemetry(task: Promise<void>): void {
  waitUntil(task);
}

/**
 * A failure that counts against the provider's circuit breaker. A request the provider refused because
 * of its own content (400 / 413 / 422) says nothing about the provider's health, and counting it let one
 * user's oversized input take a provider out for everybody for 30 seconds.
 */
function countsAgainstProvider(err: unknown): boolean {
  return !(err instanceof ProviderHttpError && CLIENT_CAUSED_STATUSES.has(err.status));
}

/** Rate limited: decided from the HTTP status when there is one, from the message text only otherwise. */
function isRateLimitError(err: unknown, message: string): boolean {
  if (err instanceof ProviderHttpError) return err.status === 429;
  const lower = message.toLowerCase();
  return message.includes('429') || lower.includes('rate limit') || lower.includes('quota');
}

/** The AI_PROVIDERS entry of the model that really answered (Gemini may answer with its fallback model). */
function targetForModel(model: unknown, chosen: ProviderTarget): ProviderTarget {
  if (typeof model !== 'string' || model === chosen.model) return chosen;
  return AI_PROVIDERS.find((p) => p.model === model) ?? { ...chosen, name: model, model };
}

/**
 * Multi-provider execution with Upstash Redis distributed load balancing, circuit breaking, and automatic fallback.
 * When a safety filter blocks the text, one other provider is asked, because filters also block harmless text. If that
 * one blocks it too, this throws AI_CONTENT_BLOCKED. A block never counts as a fault of the provider.
 */
export async function executeAiCompletion(
  prompt: string,
  systemPrompt?: string,
  userId?: string,
  onToken?: (token: string) => void,
  temperatureOverride?: number,
  options?: {
    /** Absolute epoch ms by which this call must finish. Callers making several calls for one request share one value. */
    deadlineAt?: number;
    /** Most tokens the answer may use (see AI_OUTPUT_BUDGET). Defaults to AI_OUTPUT_BUDGET.testDefault. */
    maxOutputTokens?: number;
    /** Aborts the provider call when the caller's client disconnects (see clientAbortSignal in aiHttp.ts). */
    signal?: AbortSignal;
    /** One of two answers that are compared: it gets other models than the other side. */
    side?: CompareSide;
  }
): Promise<{ text: string; model: string; truncated?: boolean; stopReason?: 'filtered'; usage?: TokenUsage }> {
  const startTime = new Date();
  const maxTokens = Math.max(100, Math.floor(options?.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS));
  const deadlineAt = options?.deadlineAt ?? Date.now() + AI_DEFAULT_BUDGET_MS;

  // 1. Gather all candidates that have valid API keys
  const groqAvailable = Boolean(getApiKey('groq'));
  const geminiAvailable = Boolean(getApiKey('gemini'));
  const openRouterAvailable = Boolean(getApiKey('openrouter'));

  const candidates: ProviderTarget[] = AI_PROVIDERS.filter((p) => {
    if (p.id.startsWith('groq') && !groqAvailable) return false;
    if (p.id.startsWith('gemini') && !geminiAvailable) return false;
    if (p.id.startsWith('openrouter') && !openRouterAvailable) return false;
    return true;
  });

  if (candidates.length === 0) {
    console.error(
      '[AI] No AI providers configured. Set GROQ_API_KEY, GEMINI_API_KEY, or OPENROUTER_API_KEY in the server environment.'
    );
    throw aiError('AI_NOT_CONFIGURED');
  }

  // Helper to execute a single provider with model-specific tuning or use-case temperature override
  const dispatchToProvider = async (
    target: ProviderTarget,
    currentOnToken: ((tok: string) => void) | undefined,
    timeoutMs: number,
    signal: AbortSignal | undefined = options?.signal
  ): Promise<ProviderResult> => {
    const tuning = getModelTuning(target.model || target.id);
    const tunedSystem = systemPrompt
      ? `${systemPrompt}\n\n${tuning.extraWording}`
      : tuning.extraWording;
    const temp = temperatureOverride !== undefined ? temperatureOverride : tuning.temperature;

    // The model name comes from AI_PROVIDERS only. (It used to be repeated here per provider id, so a model
    // change in one place could silently miss the other.)
    if (target.provider === 'groq') {
      return await callGroq(prompt, tunedSystem, target.model, currentOnToken, temp, timeoutMs, maxTokens, signal);
    }
    if (target.provider === 'gemini') {
      return await callGemini(prompt, tunedSystem, target.model, currentOnToken, temp, timeoutMs, maxTokens, signal);
    }
    return await callOpenRouter(prompt, tunedSystem, target.model, currentOnToken, temp, timeoutMs, maxTokens, signal);
  };

  // 2. Select optimal provider via distributed round-robin / circuit health
  // The chosen provider first, then healthy ones by quality, and providers known to be down last
  const executionOrder = options?.side
    ? await orderForSide(candidates, options.side)
    : await orderForFailover(candidates, (await selectOptimalProvider(candidates)) || candidates[0]);
  // Someone is watching a comparison, so a model that stays silent is given up sooner
  const firstTokenMs = options?.side ? COMPARE_FIRST_TOKEN_MS : PROVIDER_TIMEOUT_MS;

  let lastError: Error | null = null;
  let lastAttempted: ProviderTarget | null = null;
  const skippedProviders = new Set<string>();
  let deadlineExceeded = false;
  let safetyBlocks = 0;

  for (const provider of executionOrder) {
    // The client left: stop before starting another paid call
    if (options?.signal?.aborted) throw aiError('AI_CLIENT_ABORTED');

    // The key was refused, or the family's safety filter blocked this text: its sibling models would do the same
    if (skippedProviders.has(provider.provider)) {
      continue;
    }

    const remainingMs = deadlineAt - Date.now();
    if (remainingMs < MIN_ATTEMPT_MS) {
      deadlineExceeded = true;
      break;
    }
    const attemptTimeoutMs = Math.min(maxTokens >= LONG_OUTPUT_TOKENS ? LONG_PROVIDER_TIMEOUT_MS : PROVIDER_TIMEOUT_MS, remainingMs);

    // Counts only text that actually reached the client: hidden <think> text does not block a retry or failover
    lastAttempted = provider;
    let tokensEmitted = 0;
    const emitToClient = onToken
      ? (tok: string) => {
          tokensEmitted++;
          onToken(tok);
        }
      : undefined;
    const stream: { filter: ReturnType<typeof createReasoningStreamFilter> | null } = { filter: null };

    try {
      const result = await withTransientRetry(
        () => {
          // A fresh filter per attempt (a retry only happens while nothing has reached the client)
          const filter = emitToClient ? createReasoningStreamFilter(emitToClient) : null;
          stream.filter = filter;
          if (!filter) return dispatchToProvider(provider, undefined, attemptTimeoutMs);

          // Streaming: only the wait for the first token is capped (PROVIDER_TIMEOUT_MS); after that the stream may
          // run until the request's own deadline instead of being cut off mid-document at a fixed 20 s.
          const attempt = new AbortController();
          const unlink = linkSignal(attempt, options?.signal);
          let firstTokenTimer: ReturnType<typeof setTimeout> | undefined = setTimeout(
            () => attempt.abort(),
            Math.min(firstTokenMs, Math.max(0, deadlineAt - Date.now()))
          );
          const onRawToken = (tok: string) => {
            if (firstTokenTimer) {
              clearTimeout(firstTokenTimer);
              firstTokenTimer = undefined;
            }
            filter.push(tok);
          };
          return dispatchToProvider(provider, onRawToken, Math.max(MIN_ATTEMPT_MS, deadlineAt - Date.now()), attempt.signal).finally(() => {
            if (firstTokenTimer) clearTimeout(firstTokenTimer);
            unlink();
          });
        },
        // Retrying after tokens reached the client would send them twice
        { deadlineAt, canRetry: () => tokensEmitted === 0 }
      );
      const text = stripReasoningText(result.text || '');
      const served = targetForModel(result.servedModel, provider);
      if (result.safetyBlock && tokensEmitted === 0) {
        safetyBlocks++;
        console.warn(`[AI] The safety filter of ${served.name} blocked the text.`);
        if (safetyBlocks === 2) {
          const blocked = aiError('AI_CONTENT_BLOCKED');
          blocked.model = served.name;
          throw blocked;
        }
        skippedProviders.add(provider.provider);
        lastError = new Error('blocked by a safety filter');
        // Without another provider to ask, the part that was written is used, marked as cut off
        if (!text.trim() || executionOrder.slice(executionOrder.indexOf(provider) + 1).some((p) => !skippedProviders.has(p.provider))) continue;
      }
      if (text && text.trim().length > 0) {
        if (result.truncated) {
          console.warn(
            result.stopReason === 'filtered'
              ? `[AI] ${served.name} stopped the answer before its end (content filter or similar).`
              : `[AI] ${served.name} stopped at the output limit (${maxTokens} tokens); the answer is cut off.`
          );
        }
        stream.filter?.flush();
        await recordProviderSuccess(served.id);
        const modelName = `${served.name} (${served.model})`;

        // Async non-blocking telemetry to Langfuse (sizes and timing only, never user text or output)
        sendTelemetry(recordLangfuseGeneration({
          traceName: 'bedrock_ai_completion',
          model: modelName,
          userId,
          startTime,
          endTime: new Date(),
          metadata: {
            providerId: served.id,
            providerModel: served.model,
            inputChars: prompt.length + (systemPrompt?.length ?? 0),
            outputChars: text.length,
            truncated: result.truncated,
            ...(result.usage
              ? { inputTokens: result.usage.inputTokens, outputTokens: result.usage.outputTokens }
              : {}),
          },
        }).catch((e) => console.warn('[Langfuse] Error in recordLangfuseGeneration:', e)));

        return {
          text,
          model: modelName,
          // Only present when true / known, so normal answers keep exactly the same shape
          ...(result.truncated ? { truncated: true } : {}),
          ...(result.stopReason ? { stopReason: result.stopReason } : {}),
          ...(result.usage ? { usage: result.usage } : {}),
        };
      }
    } catch (err: any) {
      // The client left and cancelled the call: that says nothing about the provider, and nothing more should be tried
      if (options?.signal?.aborted) throw aiError('AI_CLIENT_ABORTED');
      if (err instanceof AiCompletionError) throw err;

      // When Gemini broke mid-answer this is the model that was answering, which may be its fallback
      const failed = targetForModel(err?.servedModel, provider);
      const errMsg = clip(err?.message || String(err));
      const rateLimited = isRateLimitError(err, errMsg);
      console.warn(`[LoadBalancer] Provider ${failed.name} failed:`, errMsg);
      if (err instanceof ProviderHttpError && err.status === 404) {
        // The provider no longer offers this model (this is how the retired Llama models went unnoticed).
        // One JSON line, so a log alert can match "type":"ai_model_missing".
        console.error(JSON.stringify({ type: 'ai_model_missing', provider: provider.id, model: provider.model, status: 404 }));
      }
      // A request the provider refused because of its own content is not a sign the provider is unhealthy
      // A refused key (401 / 402 / 403) is refused for every model on it, so the sibling models are skipped too.
      // A 429 is not: Groq and Gemini count their limits per model (Groq's headers show a separate budget per model,
      // Gemini's error names a "...PerProjectPerModel" quota), so when one model is out of quota, for example Gemini
      // Flash after its 20 free requests a day, its sibling may still answer. The model that answered 429 is left
      // alone for as long as the provider asked (15 s to 10 min).
      const keyRefused = err instanceof ProviderHttpError && KEY_LEVEL_STATUSES.has(err.status);
      if (countsAgainstProvider(err)) {
        await recordProviderFailure(failed.id, errMsg, { rateLimited, cooldownMs: rateLimitCooldownMs(err), siblings: keyRefused });
      }
      lastError = err;

      if (keyRefused) {
        skippedProviders.add(provider.provider);
      }

      // If tokens have already been streamed to the client, we cannot fail over transparently
      if (tokensEmitted > 0) {
        const interrupted = aiError('AI_STREAM_INTERRUPTED');
        interrupted.model = failed.name; // so the failed-call trace names the model
        throw interrupted;
      }
    }
  }

  const failureCode: AiErrorCode = deadlineExceeded ? 'AI_DEADLINE_EXCEEDED' : 'AI_ALL_PROVIDERS_FAILED';

  // Record failure trace in Langfuse (error code only: upstream messages can echo request content)
  sendTelemetry(recordLangfuseGeneration({
    traceName: 'bedrock_ai_completion',
    model: 'all_providers_failed',
    userId,
    startTime,
    endTime: new Date(),
    level: 'ERROR',
    statusMessage: failureCode,
    metadata: { inputChars: prompt.length + (systemPrompt?.length ?? 0) },
  }).catch((e) => console.warn('[Langfuse] Error reporting failure:', e)));

  console.error(
    `[AI] ${deadlineExceeded ? 'Deadline reached before a provider succeeded' : 'All providers failed'}. Last error: ${clip(lastError?.message || 'Unknown provider error')}`
  );
  const failure = aiError(failureCode);
  failure.model = (lastAttempted ?? executionOrder[0]).name;
  throw failure;
}
