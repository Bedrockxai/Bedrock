import * as z from 'zod/mini';

/** The six kinds of prompt, with the names the server knows. */
export const Mode = z.enum(['coding_agent', 'image_generation', 'video_generation', 'freelancer_brief', 'hackathon_pitch', 'no_code']);
export type Mode = z.infer<typeof Mode>;

/** Longest texts the server takes (api/_lib/aiHttp.ts, INPUT_LIMITS). */
export const LIMITS = { idea: 4_000, answer: 1_000, prompt: 20_000, instruction: 2_000 } as const;

export const NOT_SURE = 'Not sure, choose for me';

/** A question as the panel shows it. */
export const Question = z.object({
  id: z.string(),
  text: z.string(),
  /** Pick one, pick as many as you like, or write something. */
  kind: z.enum(['one', 'many', 'text']),
  options: z.array(z.string()),
});
export type Question = z.infer<typeof Question>;

/** By question id. A question without an entry was skipped. */
export const Answers = z.record(z.string(), z.union([z.string(), z.array(z.string())]));
export type Answers = z.infer<typeof Answers>;

/** What the panel shows about the person who is signed in. */
export const Account = z.object({
  email: z.string().check(z.maxLength(320)),
  /** The name of the plan, in the words of the website. */
  plan: z.string().check(z.maxLength(60)),
});
export type Account = z.infer<typeof Account>;

/** The server read the text and will not work on it as it is. Not a fault, and nothing that was typed is lost. */
export const Refusal = z.object({
  reason: z.string(),
  examples: z.array(z.string()),
  /** The person may say that this is an idea after all. */
  canOverride: z.boolean(),
});
export type Refusal = z.infer<typeof Refusal>;

// What the server sends. Only the fields that are used are listed, everything else is ignored.

const ServerQuestion = z.object({
  id: z.union([z.string(), z.number()]),
  questionText: z.string().check(z.minLength(1)),
  questionType: z.optional(z.string()),
  options: z.optional(z.nullable(z.array(z.string()))),
});

export const QuestionsReply = z.discriminatedUnion('status', [
  z.object({ status: z.literal('questions'), questions: z.array(ServerQuestion) }),
  z.object({
    status: z.literal('needs_detail'),
    reason: z._default(z.string(), 'not_a_request'),
    examples: z._default(z.array(z.string()), []),
    canOverride: z._default(z.boolean(), false),
  }),
]);

/** One event of the writing stream. A field that is missing means: this event is about something else. */
export const WriteEvent = z.object({
  token: z.optional(z.string()),
  phase: z.optional(z.string()),
  done: z.optional(z.boolean()),
  promptText: z.optional(z.string()),
  truncated: z.optional(z.boolean()),
  error: z.optional(z.unknown()),
});

export const RefineReply = z.object({
  updatedMarkdown: z.string().check(z.minLength(1)),
  summary: z._default(z.string(), ''),
});

export const ErrorReply = z.object({
  error: z.optional(z.unknown()),
  code: z.optional(z.string()),
  reason: z.optional(z.string()),
  retryAfterSeconds: z.optional(z.number()),
});

/** The way out at the end of every list. It cannot be chosen together with others. */
export const isNotSure = (option: string) => /^not sure\b/i.test(option);

/** Turns the server's question into ours. Every list of options ends with the way out. */
export function toQuestion(raw: z.infer<typeof ServerQuestion>): Question {
  const options = [...new Set((raw.options ?? []).map((o) => o.trim()).filter(Boolean))];
  const real = options.filter((o) => !isNotSure(o));
  if (raw.questionType === 'free_text' || !real.length) return { id: String(raw.id), text: raw.questionText.trim(), kind: 'text', options: [] };
  return {
    id: String(raw.id),
    text: raw.questionText.trim(),
    kind: raw.questionType === 'multi_select' ? 'many' : 'one',
    options: [...real, options.find(isNotSure) ?? NOT_SURE],
  };
}
