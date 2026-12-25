import * as z from 'zod/mini';

/**
 * Every message between the parts of the extension. Each one is checked when it arrives, because a message is outside
 * input: the script in a page runs next to code that is not ours.
 *
 *   content/...  from the script in a page to the background
 *   panel/...    from one of the extension's own pages to the background
 *   bg/...       from the background to a page or to the panel
 */
export const SiteId = z.enum(['chatgpt', 'claude', 'lovable', 'bolt', 'v0', 'generic']);
export type SiteId = z.infer<typeof SiteId>;

/** Longest text that is passed around. Far above what the server takes, so nothing is ever cut without a word. */
export const MAX_TEXT = 200_000;

const id = z.uuid();
const hash = z.string().check(z.length(64), z.regex(/^[0-9a-f]+$/));
const envelope = { requestId: id };

/** The text of the one box the person chose. */
export const CapturedText = z.object({
  site: SiteId,
  siteName: z.string().check(z.maxLength(60)),
  text: z.string().check(z.maxLength(MAX_TEXT)),
  /** Real length. Larger than `text` only when the text was too long to pass on. */
  length: z.int().check(z.nonnegative()),
  textHash: hash,
  fieldId: id,
  canInsert: z.boolean(),
  /** The box still holds the prompt that Bedrock put there. That is no new idea. */
  ours: z.boolean(),
});
export type CapturedText = z.infer<typeof CapturedText>;

/** A captured text and where it came from. `captureId` lets the panel notice that it already has it. */
export const Capture = z.object({
  captureId: id,
  tabId: z.int(),
  windowId: z.int(),
  captured: z.nullable(CapturedText),
  /**
   * Ask the questions right away. False when the person only opened the panel on some page: a half-written mail must
   * not be sent anywhere before the person has seen it in the panel.
   */
  go: z.boolean(),
  /** The browser does not let extensions work on this page, for example its own settings. */
  blocked: z.boolean(),
});
export type Capture = z.infer<typeof Capture>;

const insert = { fieldId: id, expectedHash: hash, text: z.string().check(z.minLength(1), z.maxLength(MAX_TEXT)), force: z.boolean() };
const undo = { fieldId: id, force: z.boolean() };

export const Message = z.discriminatedUnion('type', [
  z.object({ type: z.literal('content/open'), ...envelope, captured: CapturedText }),
  z.object({ type: z.literal('content/fieldLost'), ...envelope, fieldId: id }),

  z.object({ type: z.literal('panel/ready'), ...envelope, windowId: z.optional(z.int()), tabId: z.optional(z.int()) }),
  z.object({ type: z.literal('panel/capture'), ...envelope, windowId: z.optional(z.int()) }),
  z.object({ type: z.literal('panel/insert'), ...envelope, ...insert }),
  z.object({ type: z.literal('panel/undo'), ...envelope, ...undo }),

  z.object({ type: z.literal('bg/capture'), ...envelope }),
  z.object({ type: z.literal('bg/insert'), ...envelope, ...insert }),
  z.object({ type: z.literal('bg/undo'), ...envelope, ...undo }),
  z.object({ type: z.literal('bg/captured'), ...envelope, capture: Capture }),
  z.object({ type: z.literal('bg/fieldLost'), ...envelope, fieldId: id }),
]);
export type Message = z.infer<typeof Message>;
export type MessageType = Message['type'];
export type MessageOf<T extends MessageType> = Extract<Message, { type: T }>;

export const InsertResult = z.discriminatedUnion('status', [
  z.object({ status: z.literal('inserted'), method: z.enum(['native', 'command', 'paste']) }),
  /** The box holds another text than the one that was read. */
  z.object({ status: z.literal('changed') }),
  /** The box, the tab or our script in it is gone. */
  z.object({ status: z.literal('missing') }),
  z.object({ status: z.literal('failed'), reason: z.string().check(z.maxLength(200)) }),
]);
export type InsertResult = z.infer<typeof InsertResult>;

const nothing = z.object({});

/** What comes back for each message. Answers are checked as well. */
export const Replies = {
  'content/open': z.object({ opened: z.enum(['panel', 'window']) }),
  'content/fieldLost': nothing,
  'panel/ready': z.object({ capture: z.nullable(Capture) }),
  'panel/capture': z.object({ capture: z.nullable(Capture) }),
  'panel/insert': InsertResult,
  'panel/undo': InsertResult,
  'bg/capture': z.object({ captured: z.nullable(CapturedText) }),
  'bg/insert': InsertResult,
  'bg/undo': InsertResult,
  /** Whether an open panel has taken it. */
  'bg/captured': z.object({ taken: z.boolean() }),
  'bg/fieldLost': nothing,
} satisfies Record<MessageType, z.ZodMiniType>;
export type ReplyTo<T extends MessageType> = z.infer<(typeof Replies)[T]>;

/** Answers travel in this wrapper, so a refusal can be told from an answer. */
export const Envelope = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), value: z.unknown() }),
  z.object({ ok: z.literal(false), code: z.enum(['REFUSED', 'FAILED']) }),
]);
export type Envelope = z.infer<typeof Envelope>;
