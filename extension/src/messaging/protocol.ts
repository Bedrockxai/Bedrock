import * as z from 'zod/mini';

/**
 * Every message between the parts of the extension. Each one is checked when it arrives, because a message is outside
 * input: the script in a page runs next to code that is not ours.
 *
 *   content/...  from the script in a page to the background
 *   panel/...    from one of the extension's own pages to the background
 *   bg/...       from the background to a page or to the panel
 *
 * All of these checks are functions, and `schema(Capture)` builds one when it is needed for the first time. Building every
 * one of them was the longest part of what our script does while a page loads, and a page needs only a few.
 */
const built = new Map<() => unknown, unknown>();
export function schema<T>(build: () => T): T {
  if (!built.has(build)) built.set(build, build());
  return built.get(build) as T;
}
type From<Build extends () => z.ZodMiniType> = z.infer<ReturnType<Build>>;

export const SiteId = () => z.enum(['chatgpt', 'claude', 'lovable', 'bolt', 'v0', 'generic']);
export type SiteId = From<typeof SiteId>;

/** Longest text that is passed around. Far above what the server takes, so nothing is ever cut without a word. */
export const MAX_TEXT = 200_000;

const id = () => z.uuid();
const hash = () => z.string().check(z.length(64), z.regex(/^[0-9a-f]+$/));
/** 32 random bytes, in letters that can stand in an address. */
const state = () => z.string().check(z.regex(/^[\w-]{43}$/));
/** What the website hands over when the person has said yes. Good for one try. */
const code = () => z.string().check(z.regex(/^[\w.~-]{16,512}$/));
const token = () => z.string().check(z.minLength(1), z.maxLength(8192));

/** The text of the one box the person chose. */
export const CapturedText = () => z.object({
  site: schema(SiteId),
  siteName: z.string().check(z.maxLength(60)),
  text: z.string().check(z.maxLength(MAX_TEXT)),
  /** Real length. Larger than `text` only when the text was too long to pass on. */
  length: z.int().check(z.nonnegative()),
  textHash: schema(hash),
  fieldId: schema(id),
  canInsert: z.boolean(),
  /** The box still holds the prompt that Bedrock put there. That is no new idea. */
  ours: z.boolean(),
});
export type CapturedText = From<typeof CapturedText>;

/** A captured text and where it came from. `captureId` lets the panel notice that it already has it. */
export const Capture = () => z.object({
  captureId: schema(id),
  tabId: z.int(),
  windowId: z.int(),
  captured: z.nullable(schema(CapturedText)),
  /**
   * Ask the questions right away. True on the five sites, and when the person pointed at a box with the right mouse
   * button. False for the shortcut and the toolbar button on any other page: a half-written mail must not be sent
   * anywhere before the person has seen it in the panel.
   */
  go: z.boolean(),
  /** The browser does not let extensions work on this page, for example its own settings. */
  blocked: z.boolean(),
});
export type Capture = From<typeof Capture>;

/** The parts of the session's storage that the panel uses. */
export const SessionKey = () => z.enum(['session.draft', 'session.link']);

const insert = () => ({ fieldId: schema(id), expectedHash: schema(hash), text: z.string().check(z.minLength(1), z.maxLength(MAX_TEXT)), force: z.boolean() });
const undo = () => ({ fieldId: schema(id), force: z.boolean() });

/** One kind of message: its name, and what it carries. */
const kind = <T extends string, S extends object>(type: T, carries: () => S) => () => z.object({ type: z.literal(type), requestId: schema(id), ...carries() });
const nothingElse = () => ({});

const Messages = {
  'content/open': kind('content/open', () => ({ captured: schema(CapturedText) })),
  'content/fieldLost': kind('content/fieldLost', () => ({ fieldId: schema(id) })),
  /** The button's first question: may it be here? */
  'content/hello': kind('content/hello', nothingElse),
  /** The person does not want the button on this site. */
  'content/hide': kind('content/hide', nothingElse),
  // Only from the website's connect page
  'content/connect': kind('content/connect', () => ({ code: schema(code), state: schema(state) })),
  'content/cancelled': kind('content/cancelled', () => ({ state: schema(state) })),

  'panel/ready': kind('panel/ready', () => ({ windowId: z.optional(z.int()), tabId: z.optional(z.int()) })),
  'panel/capture': kind('panel/capture', () => ({ windowId: z.optional(z.int()) })),
  'panel/insert': kind('panel/insert', insert),
  'panel/undo': kind('panel/undo', undo),
  /** `refused`: the server did not take this one any more, so a new one is needed. */
  'panel/getToken': kind('panel/getToken', () => ({ refused: z.optional(schema(token)) })),
  'panel/signIn': kind('panel/signIn', nothingElse),
  'panel/signOut': kind('panel/signOut', nothingElse),
  /** The panel is writing for this box, or has stopped. */
  'panel/busy': kind('panel/busy', () => ({ fieldId: schema(id), busy: z.boolean() })),
  /** Our page stands in a frame of a site and asks whether we have put it there. */
  'panel/drawer': kind('panel/drawer', () => ({ key: schema(id) })),
  'panel/close': kind('panel/close', nothingElse),
  /**
   * What our page in that frame cannot reach itself in Firefox (src/storage/items.ts). Without a value it reads, with null
   * it deletes. Only these two: neither tokens nor the keys of drawers can be asked for.
   */
  'panel/session': kind('panel/session', () => ({ key: schema(SessionKey), value: z.optional(z.unknown()) })),

  /** `guess`: without a box that the person is in, the most likely one will do. Never together with `go`. */
  'bg/capture': kind('bg/capture', () => ({ guess: z.boolean() })),
  'bg/insert': kind('bg/insert', insert),
  'bg/undo': kind('bg/undo', undo),
  'bg/captured': kind('bg/captured', () => ({ capture: schema(Capture) })),
  'bg/fieldLost': kind('bg/fieldLost', () => ({ fieldId: schema(id) })),
  'bg/button': kind('bg/button', () => ({ hidden: z.boolean() })),
  'bg/busy': kind('bg/busy', () => ({ fieldId: schema(id), busy: z.boolean() })),
  /** Null closes the drawer. */
  'bg/drawer': kind('bg/drawer', () => ({ key: z.nullable(schema(id)) })),
};
export type MessageType = keyof typeof Messages;
export type MessageOf<T extends MessageType> = From<(typeof Messages)[T]>;
export type Message = { [T in MessageType]: MessageOf<T> }[MessageType];

/** Null: this is no message of ours, or not a correct one. Fields that nobody asked for are dropped. */
export function readMessage(raw: unknown): Message | null {
  const type = raw !== null && typeof raw === 'object' && 'type' in raw ? raw.type : null;
  if (typeof type !== 'string' || !Object.hasOwn(Messages, type)) return null;
  const parsed = schema<z.ZodMiniType<Message>>(Messages[type as MessageType]).safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export const InsertResult = () => z.discriminatedUnion('status', [
  z.object({ status: z.literal('inserted'), method: z.enum(['native', 'command', 'paste']) }),
  /** The box holds another text than the one that was read. */
  z.object({ status: z.literal('changed') }),
  /** The box, the tab or our script in it is gone. */
  z.object({ status: z.literal('missing') }),
  z.object({ status: z.literal('failed'), reason: z.string().check(z.maxLength(200)) }),
]);
export type InsertResult = From<typeof InsertResult>;

const nothing = () => z.object({});

/** What comes back for each message. Answers are checked as well. */
export const Replies = {
  'content/open': () => z.object({ opened: z.enum(['panel', 'drawer', 'window']) }),
  'content/fieldLost': nothing,
  'content/hello': () => z.object({ hidden: z.boolean() }),
  'content/hide': nothing,
  'content/connect': () => z.object({ ok: z.boolean() }),
  'content/cancelled': nothing,
  'panel/ready': () => z.object({ capture: z.nullable(schema(Capture)) }),
  'panel/capture': () => z.object({ capture: z.nullable(schema(Capture)) }),
  'panel/insert': InsertResult,
  'panel/undo': InsertResult,
  /** No token: nobody is signed in. `problem`: somebody is, but a new one could not be had (an ErrorCode). */
  'panel/getToken': () => z.object({ token: z.nullable(schema(token)), problem: z.optional(z.string().check(z.maxLength(40))) }),
  /** The page to open. */
  'panel/signIn': () => z.object({ url: z.url() }),
  /** False: this device has forgotten the account, but the server could not be told. */
  'panel/signOut': () => z.object({ told: z.boolean() }),
  'panel/busy': nothing,
  /** Where the drawer is, and which windows are open. Null: we have not put it there. */
  'panel/drawer': () => z.object({ place: z.nullable(z.object({ tabId: z.int(), windowId: z.int(), isPrivate: z.boolean(), windows: z.array(z.int()) })) }),
  'panel/close': nothing,
  'panel/session': () => z.object({ value: z.optional(z.unknown()) }),
  'bg/capture': () => z.object({ captured: z.nullable(schema(CapturedText)) }),
  'bg/insert': InsertResult,
  'bg/undo': InsertResult,
  /** Whether an open panel has taken it. */
  'bg/captured': () => z.object({ taken: z.boolean() }),
  'bg/fieldLost': nothing,
  'bg/button': nothing,
  'bg/busy': nothing,
  /** The key of the drawer that is open now. Its frame has loaded, whatever is in it. */
  'bg/drawer': () => z.object({ open: z.nullable(schema(id)) }),
} satisfies Record<MessageType, () => z.ZodMiniType>;
export type ReplyTo<T extends MessageType> = From<(typeof Replies)[T]>;

/** Answers travel in this wrapper, so a refusal can be told from an answer. */
export const Envelope = () => z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), value: z.unknown() }),
  z.object({ ok: z.literal(false), code: z.enum(['REFUSED', 'FAILED']) }),
]);
export type Envelope = From<typeof Envelope>;
