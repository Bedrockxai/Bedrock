import type * as z from 'zod/mini';
import { browser } from 'wxt/browser';
import { uuid } from '../lib/uuid';
import { Envelope, Replies, schema, type Message, type MessageType, type ReplyTo } from './protocol';

type Unsent<M extends Message> = M extends Message ? Omit<M, 'requestId'> : never;

export class MessageError extends Error {
  /** `NOBODY`: no part of the extension was listening. */
  readonly code: 'NOBODY' | 'REFUSED' | 'FAILED' | 'BAD_REPLY';

  constructor(code: MessageError['code'], type: string) {
    super(`${type}: ${code}`);
    this.name = 'MessageError';
    this.code = code;
  }
}

function read<T extends MessageType>(type: T, raw: unknown): ReplyTo<T> {
  if (raw === undefined || raw === null) throw new MessageError('NOBODY', type);
  const envelope = schema(Envelope).safeParse(raw);
  if (!envelope.success) throw new MessageError('BAD_REPLY', type);
  if (!envelope.data.ok) throw new MessageError(envelope.data.code, type);
  const reply = schema<z.ZodMiniType>(Replies[type]).safeParse(envelope.data.value);
  if (!reply.success) throw new MessageError('BAD_REPLY', type);
  return reply.data as ReplyTo<T>;
}

/** The browser reports a missing listener as an error with a text, not a code. */
const nobody = (error: unknown) => /receiving end does not exist|could not establish connection|message port closed|no tab with id|invalid tab id/i.test(error instanceof Error ? error.message : String(error));

async function send<M extends Unsent<Message>>(message: M, deliver: (full: Message) => Promise<unknown>): Promise<ReplyTo<M['type']>> {
  let raw: unknown;
  try {
    raw = await deliver({ ...message, requestId: uuid() } as unknown as Message);
  } catch (error) {
    throw nobody(error) ? new MessageError('NOBODY', message.type) : error;
  }
  return read(message.type as M['type'], raw);
}

/** From a page or the panel to the background, or from the background to all open panels. */
export const sendToExtension = <M extends Unsent<Message>>(message: M) => send(message, (full) => browser.runtime.sendMessage(full));

/** From the background to our script in one frame of one tab. */
export const sendToTab = <M extends Unsent<Message>>(tabId: number, frameId: number, message: M) =>
  send(message, (full) => browser.tabs.sendMessage(tabId, full, { frameId }));
